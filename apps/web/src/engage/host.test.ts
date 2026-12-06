import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as Y from "yjs";
import {
  BRIDGE_INTERVAL_MS, BRIDGE_ORIGIN, CLOSE_SETTLE_MS, CommonDef, EXPORT_COLS, EXPORT_GAP, EXPORT_OFFSET, EXPORT_PAD, EXPORT_STICKY,
  EngageDoc, MAX_EXPORT_STICKIES, MAX_RESPONDENTS, registerKind, type ActivityKind, type ActivitySnapshot,
  type StoredDef,
} from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { createBoardId, type ShapeOf } from "@open-board/schema";
import { BoardStore, type StoreChange } from "../app/store";
import { Editor } from "../app/engine/editor";
import { LiveSync } from "../sync/live";
import { BoardSession } from "../sync/session";
import { CAP_NOTICE, EngageHost, SESSION_UNREACHABLE, SESSION_WAIT_MS, SESSION_WAITING, SIZE_WATCH_MS } from "./host";
import { insertActivity } from "./insert";
import { AUTOSTART_KEY } from "./storage";
import { ParticipantClient } from "../join/client";

const offs: Array<() => void> = [];
beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
  offs.push(registerKind(testKind));
});
afterAll(() => offs.forEach((f) => f()));

const cleanup: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  cleanup.splice(0).forEach((f) => f());
  vi.useRealTimers();
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const editor = new Editor(store, el);
  const live = new LiveSync(store, "test-board", { connect: false, user: { name: "Ann", color: "#1971c2" } });
  const session = new BoardSession(editor, live);
  const host = new EngageHost(editor, session, live, { connect: false, persist: false });
  const writes: StoreChange[] = [];
  store.subscribe((c) => c.origin === BRIDGE_ORIGIN && writes.push(c));
  cleanup.push(() => {
    host.destroy();
    session.destroy();
    live.destroy();
    editor.destroy();
    store.destroy();
  });
  const card = (id: string) => store.getShape(id) as ShapeOf<"activity">;
  const results = (id: string) => card(id).results ?? null;
  return { store, editor, live, session, host, writes, card, results };
}

/** A participant writing into the host's engage doc. */
const answer = (host: EngageHost, id: string, key: string, pick: number) =>
  new EngageDoc(host.engage!.doc, "participant").respond(id, key, { pick });

/** Let promise chains settle (fake timers don't fake microtasks). */
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("EngageHost session", () => {
  it("startSession writes the board link and the engage session", async () => {
    const t = mk();
    expect(t.host.getView()).toMatchObject({ link: null, hosting: false, hostPresent: false, joinUrl: null });
    await t.host.startSession("Retro");
    const link = t.session.collab.engage()!;
    expect(link).toMatchObject({ by: { key: t.session.key } });
    expect(t.host.engage!.session()).toMatchObject({ id: link.sessionId, title: "Retro", endedAt: null });
    const v = t.host.getView();
    expect(v).toMatchObject({ hosting: true, hostPresent: true, participants: 0 });
    expect(v.joinUrl!.endsWith(`/join/#${link.engageId}`)).toBe(true);
    expect(t.editor.engageCard.liveSessionId).toBe(link.sessionId);
    // Board presence says this tab hosts.
    expect((t.live.awareness.getLocalState() as { hosting?: boolean }).hosting).toBe(true);
    // Not undoable.
    t.store.undo();
    expect(t.session.collab.engage()).not.toBeNull();
  });

  it("endSession closes everything, writes final snapshots and clears the link", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    const e = t.host.engage!;
    answer(t.host, id, "pa000001", 1);
    t.host.endSession();
    expect(e.session()?.endedAt).not.toBeNull();
    expect(e.activity(id)?.state).toBe("closed");
    expect(t.results(id)).toMatchObject({ state: "closed", respondents: 1 });
    expect(t.session.collab.engage()).toBeNull();
    expect(t.host.getView()).toMatchObject({ link: null, hosting: false });
    expect(t.host.engage).toBeNull();
    // The card is closed for everyone now.
    expect(t.host.getView().activities[0]).toMatchObject({ state: "closed", respondents: 1, oldSession: true });
  });

  it("endSession right after Stop still writes the final snapshot", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    answer(t.host, id, "pa000001", 1);
    t.host.stop(id);
    t.host.endSession();
    expect(t.results(id)).toMatchObject({ state: "closed", respondents: 1 });
  });

  it("link replaced by another id: the host drops its doc and joins the new one", async () => {
    const t = mk();
    await t.host.startSession();
    const old = t.host.engage!;
    const engageId = createBoardId();
    t.session.collab.setEngage({ engageId, sessionId: "otherSession", by: { key: "otherkey1", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    await flush();
    expect(t.host.engage).not.toBe(old);
    expect(t.host.getView()).toMatchObject({ hosting: true, link: { engageId } });
    // Cleared elsewhere: idle.
    t.session.collab.clearEngage();
    await flush();
    expect(t.host.engage).toBeNull();
    expect(t.host.getView()).toMatchObject({ hosting: false, hostPresent: false });
  });

  it("host away and take over; resume after reload for the starter", async () => {
    const t = mk();
    t.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s1", by: { key: "someoneelse", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    await flush();
    expect(t.host.getView()).toMatchObject({ hosting: false, hostPresent: false });
    const taking = t.host.takeOver();
    // Nobody syncs the session: take over still finishes after the wait.
    await vi.advanceTimersByTimeAsync(SESSION_WAIT_MS);
    await taking;
    expect(t.host.getView()).toMatchObject({ hosting: true, hostPresent: true });
    // A new tab of the starter resumes hosting by itself.
    const u = mk();
    u.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s2", by: { key: u.session.key, name: "Ann", color: "#1971c2" }, startedAt: 1 });
    await flush();
    expect(u.host.getView().hosting).toBe(true);
    expect(u.host.engage).not.toBeNull();
  });

  it("a host control pressed before the session synced acts once it arrives", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    // The session runs elsewhere: a peer's engage doc has it, with this card open.
    const peer = new EngageDoc(new Y.Doc(), "peer");
    peer.startSession("s1", "", { key: "someoneelse", name: "Bob", color: "#1971c2" });
    peer.open(id, t.card(id).props.def as StoredDef);
    t.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s1", by: { key: "someoneelse", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    await flush();
    t.host.stop(id);
    await flush();
    expect(t.host.engage!.session()).toBeNull();
    Y.applyUpdate(t.host.engage!.doc, Y.encodeStateAsUpdate(peer.doc));
    await flush();
    expect(t.host.engage!.activity(id)!.state).toBe("closed");
  });

  it("a control after a take-over whose wait timed out says the session can't be reached (#87)", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    const toast = vi.spyOn(t.editor, "toast");
    t.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s1", by: { key: "someoneelse", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    await flush();
    const taking = t.host.takeOver();
    await flush();
    // Pending state while waiting.
    expect(toast).toHaveBeenCalledWith(SESSION_WAITING);
    await vi.advanceTimersByTimeAsync(SESSION_WAIT_MS);
    await taking;
    toast.mockClear();
    // The doc is ready but still empty: the control waits again, then says so instead of doing nothing.
    t.host.setReactions(false);
    await flush();
    expect(toast).toHaveBeenCalledWith(SESSION_WAITING);
    await vi.advanceTimersByTimeAsync(SESSION_WAIT_MS);
    expect(toast).toHaveBeenCalledWith(SESSION_UNREACHABLE);
    // Once the session syncs, controls act at once.
    const peer = new EngageDoc(new Y.Doc(), "peer");
    peer.startSession("s1", "", { key: "someoneelse", name: "Bob", color: "#1971c2" });
    peer.open(id, t.card(id).props.def as StoredDef);
    Y.applyUpdate(t.host.engage!.doc, Y.encodeStateAsUpdate(peer.doc));
    toast.mockClear();
    t.host.stop(id);
    expect(t.host.engage!.activity(id)!.state).toBe("closed");
    expect(toast).not.toHaveBeenCalled();
  });

  it("kindOp refused after waiting for the session shows a toast, not an unhandled rejection (#142)", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    const toast = vi.spyOn(t.editor, "toast");
    t.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s1", by: { key: "someoneelse", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    await flush();
    // Not ready yet: nothing throws to the caller.
    expect(() => t.host.kindOp(id, { op: "next" })).not.toThrow();
    await flush();
    // The session arrives, but the activity is not published: the op is refused.
    const peer = new EngageDoc(new Y.Doc(), "peer");
    peer.startSession("s1", "", { key: "someoneelse", name: "Bob", color: "#1971c2" });
    Y.applyUpdate(t.host.engage!.doc, Y.encodeStateAsUpdate(peer.doc));
    await flush();
    expect(toast).toHaveBeenCalledWith("Activity is not published");
    // Ready now: a refusal throws to the caller, which shows its own message.
    expect(() => t.host.kindOp(id, { op: "next" })).toThrow();
  });

  it("endSession from a tab that is not hosting ends the engage session too", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    const peer = new EngageDoc(new Y.Doc(), "peer");
    peer.startSession("s1", "", { key: "someoneelse", name: "Bob", color: "#1971c2" });
    peer.open(id, t.card(id).props.def as StoredDef);
    t.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s1", by: { key: "someoneelse", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    await flush();
    t.host.endSession();
    await flush();
    const e = t.host.engage!;
    Y.applyUpdate(e.doc, Y.encodeStateAsUpdate(peer.doc));
    await flush();
    // The end reached the engage doc (participants see it), then the link was cleared.
    expect(e.session()?.endedAt).not.toBeNull();
    expect(e.activity(id)?.state).toBe("closed");
    expect(t.session.collab.engage()).toBeNull();
    expect(t.host.getView()).toMatchObject({ link: null, hosting: false });
  });

  it("hostPresent follows board peers' hosting flag", async () => {
    const t = mk();
    t.session.collab.setEngage({ engageId: createBoardId(), sessionId: "s1", by: { key: "someoneelse", name: "Bob", color: "#1971c2" }, startedAt: 1 });
    expect(t.host.getView().hostPresent).toBe(false);
    t.live.awareness.getStates().set(99, { user: { name: "Bob", color: "#1971c2" }, cursor: null, selection: [], viewport: null, following: null, hosting: true });
    t.live.awareness.emit("change", [{ added: [99], updated: [], removed: [] }, "remote"]);
    expect(t.host.getView().hostPresent).toBe(true);
  });
});

describe("EngageHost bridge", () => {
  it("start publishes; results are throttled to one write per interval", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    expect(t.session.collab.engage()).not.toBeNull(); // started a session first
    const e = t.host.engage!;
    expect(e.activity(id)?.state).toBe("open");
    expect(e.session()?.current).toBe(id);
    expect(t.results(id)).toMatchObject({ state: "open", respondents: 0 }); // leading edge
    const before = t.writes.length;
    answer(t.host, id, "pa000001", 0);
    answer(t.host, id, "pa000002", 1);
    answer(t.host, id, "pa000003", 1);
    expect(t.writes.length).toBe(before); // inside the interval
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    expect(t.writes.length).toBe(before + 1);
    expect(t.results(id)).toMatchObject({ respondents: 3, data: { counts: [1, 2, 0] } });
    expect(t.host.getView().activities[0]).toMatchObject({ id, state: "open", respondents: 3, known: true, label: "Test activity" });
    // Nothing changed: no more writes.
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS * 3);
    expect(t.writes.length).toBe(before + 1);
  });

  it("an answer only bridges its own activity: no full pass over activities, media and clocks", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    const priv = t.host as unknown as { syncMedia(): void; runClock(c: unknown, id: string): void; schedule(c: unknown, id: string): void };
    const media = vi.spyOn(priv, "syncMedia");
    const clock = vi.spyOn(priv, "runClock");
    const sched = vi.spyOn(priv, "schedule");
    const before = t.writes.length;
    answer(t.host, id, "pa000001", 0);
    answer(t.host, id, "pa000002", 2);
    expect(media).not.toHaveBeenCalled();
    expect(clock.mock.calls.map((c) => c[1])).toEqual([id, id]);
    expect(sched.mock.calls.map((c) => c[1])).toEqual([id, id]);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    expect(t.writes.length).toBe(before + 1);
    expect(t.results(id)).toMatchObject({ respondents: 2, data: { counts: [1, 0, 1] } });
    // A session change still takes the full pass.
    t.host.engage!.setReactions(false);
    expect(media).toHaveBeenCalled();
  });

    it("stop writes the final snapshot after the settle delay; later answers are not counted", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    answer(t.host, id, "pa000001", 2);
    t.host.stop(id);
    expect(t.results(id)?.state).toBe("open");
    vi.advanceTimersByTime(CLOSE_SETTLE_MS);
    expect(t.results(id)).toMatchObject({ state: "closed", respondents: 1 });
    // A late raw write (closed activities refuse respond()).
    t.host.engage!.responses.set(`${id}|pa000009`, { rev: 0, at: 1, data: { pick: 0 } });
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS * 3);
    expect(t.results(id)).toMatchObject({ state: "closed", respondents: 1 });
    // Reopen counts it.
    await t.host.start(id);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    expect(t.results(id)).toMatchObject({ state: "open", respondents: 2 });
  });

  it("setHidden and reset (refused while open)", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    answer(t.host, id, "pa000001", 2);
    t.host.setHidden(id, true);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    expect(t.results(id)).toMatchObject({ hidden: true, respondents: 1 });
    t.host.setHidden(id, false);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    expect(t.results(id)?.hidden).toBe(false);
    t.host.reset(id);
    expect(t.results(id)).not.toBeNull();
    expect(t.host.engage!.activity(id)?.revision).toBe(0);
    t.host.stop(id);
    vi.advanceTimersByTime(CLOSE_SETTLE_MS);
    t.host.reset(id);
    expect(t.results(id)).toBeNull();
    expect(t.host.engage!.activity(id)?.revision).toBe(1);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS * 3);
    expect(t.results(id)).toBeNull();
    expect(t.host.getView().activities[0]!.state).toBe("draft");
  });

  it("hide, show and reset work on a closed card from an earlier session", () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    const old: ActivitySnapshot = { session: "oldSession", rev: 0, state: "closed", hidden: false, respondents: 2, data: { counts: [2, 0, 0] } };
    t.store.setResults(id, old);
    t.host.setHidden(id, true);
    expect(t.results(id)).toEqual({ ...old, hidden: true });
    t.host.setHidden(id, false);
    expect(t.results(id)).toEqual(old);
    t.host.reset(id);
    expect(t.results(id)).toBeNull();
    expect(t.host.getView().activities[0]!.state).toBe("draft");
  });

  it("undo on the host never touches results", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    t.store.update(id, { props: { w: 600 } });
    await t.host.start(id);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    const snap = t.results(id);
    t.store.undo();
    expect(t.card(id).props.w).toBe(480);
    expect(t.results(id)).toEqual(snap);
  });

  it("starting a second activity closes the first", async () => {
    const t = mk();
    const a = insertActivity(t.editor, "test")!;
    const b = insertActivity(t.editor, "test")!;
    await t.host.start(a);
    await t.host.start(b);
    const e = t.host.engage!;
    expect(e.activity(a)?.state).toBe("closed");
    expect(e.activity(b)?.state).toBe("open");
    vi.advanceTimersByTime(CLOSE_SETTLE_MS + BRIDGE_INTERVAL_MS);
    expect(t.results(a)?.state).toBe("closed");
    expect(t.results(b)?.state).toBe("open");
  });

  it("start on a card with results from another session clears them", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    const old: ActivitySnapshot = { session: "oldSession", rev: 0, state: "closed", hidden: false, respondents: 5, data: { counts: [5, 0, 0] } };
    t.store.setResults(id, old);
    expect(t.host.getView().activities[0]).toMatchObject({ oldSession: true, state: "closed" });
    await t.host.start(id);
    expect(t.results(id)).toMatchObject({ session: t.session.collab.engage()!.sessionId, respondents: 0, state: "open" });
  });

  it("a def edit while open is republished; a tampered def is repaired", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    t.store.update(id, { props: { def: { ...t.card(id).props.def, title: "New question" } } });
    expect((t.host.engage!.activity(id)!.def as { title: string }).title).toBe("New question");
    t.host.engage!.activitiesMap.set(id, { ...t.host.engage!.activity(id)!, def: { ...testKind.defaults(), title: "Hacked" } });
    t.store.update(id, { x: 10 });
    expect((t.host.engage!.activity(id)!.def as { title: string }).title).toBe("New question");
  });

  it("def edits outside liveFields are held while answered; going anonymous strips names (#141)", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    t.store.update(id, { props: { def: { ...t.card(id).props.def, anonymous: false } } });
    await t.host.start(id);
    new EngageDoc(t.host.engage!.doc, "participant").respond(id, "pk1", { pick: 0 }, { name: "Ada" });
    const key = `${id}|pk1`;
    expect(t.host.engage!.responses.get(key)).toMatchObject({ name: "Ada" });
    t.store.update(id, { props: { def: { ...t.card(id).props.def, anonymous: true } } });
    expect((t.host.engage!.activity(id)!.def as { anonymous: boolean }).anonymous).toBe(true);
    expect(t.host.engage!.responses.get(key)).not.toHaveProperty("name");
    // Back to named after answers: held, the published def stays anonymous.
    t.store.update(id, { props: { def: { ...t.card(id).props.def, anonymous: false, title: "Still live" } } });
    const pub = t.host.engage!.activity(id)!.def as { anonymous: boolean; title: string };
    expect(pub).toMatchObject({ anonymous: true, title: "Still live" });
  });

  it("deleting the card removes the published activity", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    t.editor.deleteShapes([id]);
    expect(t.host.engage!.activity(id)).toBeNull();
    expect(t.host.engage!.session()?.current).toBeNull();
    // Undo brings it back closed (not live).
    t.store.undo();
    expect(t.store.getShape(id)).toBeTruthy();
    expect(t.host.getView().activities[0]!.state).toBe("closed");
  });

  it("deleting a card drops its timers and state; closing the doc clears pending writes", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    answer(t.host, id, "pa000001", 1);
    answer(t.host, id, "pa000002", 1);
    const inner = t.host as unknown as { prevState: Map<string, unknown>; timers: Map<string, unknown>; pending: Set<string>; lastRun: Map<string, unknown> };
    expect(inner.prevState.has(id)).toBe(true);
    expect(inner.pending.has(id)).toBe(true);
    t.editor.deleteShapes([id]);
    expect(inner.prevState.has(id)).toBe(false);
    expect(inner.timers.has(id)).toBe(false);
    expect(inner.pending.has(id)).toBe(false);
    expect(inner.lastRun.has(id)).toBe(false);
    const b = insertActivity(t.editor, "test")!;
    await t.host.start(b);
    answer(t.host, b, "pa000001", 1);
    answer(t.host, b, "pa000002", 1);
    expect(inner.pending.has(b)).toBe(true);
    t.host.endSession();
    expect(inner.pending.size).toBe(0);
  });

  it("respondent cap notice fires once", async () => {
    const t = mk();
    const toast = vi.spyOn(t.editor, "toast");
    const id = insertActivity(t.editor, "test")!;
    await t.host.start(id);
    const p = new EngageDoc(t.host.engage!.doc, "participant");
    t.host.engage!.doc.transact(() => {
      for (let i = 0; i < MAX_RESPONDENTS + 3; i++) p.respond(id, `pk${String(i).padStart(6, "0")}`, { pick: 0 });
    });
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    expect(t.results(id)?.respondents).toBe(MAX_RESPONDENTS);
    answer(t.host, id, "pk999999", 1);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS * 2);
    expect(toast.mock.calls.filter((c) => c[0] === CAP_NOTICE)).toHaveLength(1);
    expect(t.host.getView().notice).toBe(CAP_NOTICE);
  });

  it("size watch sets overloaded", async () => {
    const store = mk();
    store.host.destroy();
    const host = new EngageHost(store.editor, store.session, store.live, { connect: false, persist: false, maxDocBytes: 50 });
    cleanup.unshift(() => host.destroy());
    await host.startSession("x".repeat(60));
    expect(host.getView().overloaded).toBe(false);
    vi.advanceTimersByTime(SIZE_WATCH_MS);
    expect(host.getView().overloaded).toBe(true);
  });
});

describe("EngageHost export", () => {
  it("exportStickies: frame to the right named after the title, 5-column grid, one undo step", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    expect(t.host.exportStickies(id)).toBeNull(); // draft
    await t.host.start(id);
    answer(t.host, id, "pa000001", 0);
    answer(t.host, id, "pa000002", 0);
    t.host.stop(id);
    vi.advanceTimersByTime(CLOSE_SETTLE_MS);
    const undo = t.store.undoManager.undoStack.length;
    const out = t.host.exportStickies(id)!;
    expect(out.count).toBe(3);
    const frame = t.store.getShape(out.frameId) as ShapeOf<"frame">;
    const card = t.card(id);
    expect(frame.props.name).toBe(card.props.def.title);
    expect(frame.x).toBe(card.x + card.props.w + EXPORT_OFFSET);
    expect(frame.y).toBe(card.y);
    const stickies = t.store.shapes().filter((s) => s.parentId === frame.id) as Array<ShapeOf<"sticky">>;
    expect(stickies.map((s) => s.props.text).sort()).toEqual(["Option 1 (2)", "Option 2 (0)", "Option 3 (0)"]);
    const s1 = stickies.find((s) => s.props.text === "Option 2 (0)")!;
    expect(s1.x).toBe(frame.x + EXPORT_PAD + EXPORT_STICKY + EXPORT_GAP);
    expect(t.store.undoManager.undoStack.length).toBe(undo + 1);
    t.store.undo();
    expect(t.store.getShape(out.frameId)).toBeUndefined();
    expect(t.store.shapes().filter((s) => s.type === "sticky")).toHaveLength(0);
  });

  it("exportStickies stops at MAX_EXPORT_STICKIES", async () => {
    const Many = CommonDef.extend({ kind: z.literal("many") });
    const many: ActivityKind = {
      ...testKind, kind: "many", label: "Many", def: Many,
      defaults: () => Many.parse({ kind: "many", title: "Lots" }),
      exportRows: () => Array.from({ length: MAX_EXPORT_STICKIES + 50 }, (_, i) => ({ text: `Row ${i}` })),
      examples: { ...testKind.examples, def: { ...testKind.examples.def, kind: "many" } },
    };
    const off = registerKind(many);
    try {
      const t = mk();
      const id = insertActivity(t.editor, "many")!;
      await t.host.start(id);
      const out = t.host.exportStickies(id)!;
      expect(out.count).toBe(MAX_EXPORT_STICKIES);
      const kids = t.store.shapes().filter((s) => s.parentId === out.frameId);
      expect(new Set(kids.map((s) => s.x)).size).toBe(EXPORT_COLS);
    } finally {
      off();
    }
  });

  it("csv: header and rows", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "test")!;
    expect(t.host.csv(id)).toBeNull();
    await t.host.start(id);
    answer(t.host, id, "pa000001", 2);
    vi.advanceTimersByTime(BRIDGE_INTERVAL_MS);
    const csv = t.host.csv(id)!;
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("item,value");
    expect(lines.slice(1)).toEqual(["Option 1,0", "Option 2,0", "Option 3,1"]);
  });
});

describe("EngageHost presentation hook", () => {
  const frame = (id: string, x: number): ShapeOf<"frame"> => ({
    id, type: "frame", parentId: "page:main", index: `a${x / 1000}`, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 900, h: 700, name: id },
  });
  async function deck() {
    const t = mk();
    t.store.put([frame("shape:slide001", 0), frame("shape:slide002", 2000)]);
    const id = insertActivity(t.editor, "test")!;
    t.store.update(id, { parentId: "shape:slide001", x: 100, y: 100 });
    await t.host.startSession();
    return { ...t, id };
  }

  it("a slide with a draft activity starts it; leaving stops it; back on a closed one sets current only", async () => {
    const t = await deck();
    t.session.startPresenting();
    await flush();
    const e = t.host.engage!;
    expect(e.activity(t.id)?.state).toBe("open");
    t.session.step(1);
    await flush();
    expect(e.activity(t.id)?.state).toBe("closed");
    expect(e.session()?.current).toBeNull();
    vi.advanceTimersByTime(CLOSE_SETTLE_MS);
    t.session.step(-1);
    await flush();
    expect(e.activity(t.id)?.state).toBe("closed");
    expect(e.session()?.current).toBe(t.id);
  });

  it("autostart off does nothing (stored per browser)", async () => {
    const t = await deck();
    t.host.setAutostart(false);
    expect(localStorage.getItem(AUTOSTART_KEY)).toBe("0");
    expect(t.host.getView().autostart).toBe(false);
    t.session.startPresenting();
    await flush();
    expect(t.host.engage!.activity(t.id)).toBeNull();
  });

  it("not the presenter does nothing", async () => {
    const t = await deck();
    t.session.collab.startPresentation({ key: "someoneelse", name: "Bob", color: "#1971c2" }, "shape:slide001");
    await flush();
    expect(t.host.engage!.activity(t.id)).toBeNull();
  });
});

describe("EngageHost reactions", () => {
  it("reactions from the engage doc reach onReaction; more than 10 a second are dropped", async () => {
    const t = mk();
    await t.host.startSession();
    const got: string[] = [];
    t.host.onReaction((r) => got.push(r.emoji));
    const p = new EngageDoc(t.host.engage!.doc, "participant");
    const by = { key: "pa000001", name: "Guest", color: "#1971c2" };
    for (let i = 0; i < 12; i++) p.react("👍", by);
    expect(got).toHaveLength(10);
    vi.advanceTimersByTime(1000);
    p.react("🎉", by);
    expect(got).toHaveLength(11);
    // Turned off for the session: none.
    t.host.setReactions(false);
    p.react("🎉", by);
    expect(got).toHaveLength(11);
  });
});

describe("EngageHost participant count", () => {
  it("counts participants from engage awareness, at most one view update per second", async () => {
    const t = mk();
    await t.host.startSession();
    const aw = (t.host as unknown as { conn: { awareness: import("y-protocols/awareness").Awareness } }).conn.awareness;
    const add = (id: number, k: string) => {
      aw.getStates().set(id, { r: "p", k });
      aw.emit("change", [{ added: [id], updated: [], removed: [] }, "remote"]);
    };
    add(101, "partkey01");
    expect(t.host.getView().participants).toBe(1);
    expect(t.editor.engageCard.participants).toBe(1);
    add(102, "partkey02");
    add(103, "partkey02");
    expect(t.host.getView().participants).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(t.host.getView().participants).toBe(2);
  });

  it("counts Answer here in the hosting tab (its awareness is not broadcast) (#91)", async () => {
    const t = mk();
    await t.host.startSession();
    const engageId = t.host.getView().link!.engageId;
    const p = new ParticipantClient(engageId, { connect: false, persist: false, storage: null });
    expect(p.engage.doc).toBe(t.host.engage!.doc);
    expect(t.host.getView().participants).toBe(1);
    p.destroy();
    vi.advanceTimersByTime(1000);
    expect(t.host.getView().participants).toBe(0);
  });
});
