import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_ORIGIN, CLOSE_SETTLE_MS, EngageDoc, QUIZ_GRACE_MS, RESPONSES_MAP, qaLive, type StoredDef } from "@open-board/schema/engage";
import { type ShapeOf } from "@open-board/schema";
import { BoardStore, type StoreChange } from "../app/store";
import { Editor } from "../app/engine/editor";
import { LiveSync } from "../sync/live";
import { BoardSession } from "../sync/session";
import { EngageHost, TICK_MS } from "./host";
import { insertActivity } from "./insert";

const offs: Array<() => void> = [];
beforeAll(() => {
  vi.useRealTimers();
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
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

/** A player writing into the host's engage doc. */
const answer = (host: EngageHost, id: string, key: string, option: number, elapsedMs: number) =>
  new EngageDoc(host.engage!.doc, "participant").respond(id, key, { option, elapsedMs }, { name: key, color: "#112233" });
const stampOf = (host: EngageHost, id: string, key: string) =>
  (host.engage!.doc.getMap(RESPONSES_MAP).get(`${id}|stamp|${key}`) as { data: { ms: number } } | undefined)?.data.ms;

/** Let promise chains settle (fake timers don't fake microtasks). */
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};


function quiz(t: ReturnType<typeof mk>, over: Record<string, unknown> = {}) {
  const id = insertActivity(t.editor, "quiz")!;
  t.store.update(id, { props: { def: { ...(t.card(id).props.def as StoredDef), timeLimitSec: 20, correct: [1], ...over } } });
  return id;
}
const def = (t: ReturnType<typeof mk>, id: string) => t.card(id).props.def as StoredDef & { correct: number[] };

describe("EngageHost: quiz", () => {
  it("publishes the redacted def; stamps answers with the host's own clock", async () => {
    const t = mk();
    const id = quiz(t);
    await t.host.start(id);
    const e = t.host.engage!;
    expect((e.activity(id)!.def as { correct: number[] }).correct).toEqual([]);
    expect(def(t, id).correct).toEqual([1]);
    vi.advanceTimersByTime(5000);
    answer(t.host, id, "honest", 1, 4800);
    expect(stampOf(t.host, id, "honest")).toBe(4800);
    vi.advanceTimersByTime(15_000);
    answer(t.host, id, "forger", 1, 0); // claims 0 ms at 20 s
    expect(stampOf(t.host, id, "forger")).toBe(18_000);
    // First stamp is final; answers can't change.
    expect(() => answer(t.host, id, "honest", 0, 1)).toThrow();
  });

  it("closes by itself at limit + grace, then counts; late answers are refused", async () => {
    const t = mk();
    const id = quiz(t);
    await t.host.start(id);
    answer(t.host, id, "p1", 1, 1000);
    vi.advanceTimersByTime(20_000 + QUIZ_GRACE_MS - 10);
    expect(t.host.engage!.activity(id)!.state).toBe("open");
    vi.advanceTimersByTime(20);
    expect(t.host.engage!.activity(id)!.state).toBe("closed");
    expect(() => answer(t.host, id, "p2", 1, 1000)).toThrow(/not open/);
    vi.advanceTimersByTime(CLOSE_SETTLE_MS + 10);
    expect(t.results(id)).toMatchObject({ state: "closed", data: { counts: [0, 1, 0, 0], revealed: false, scores: [] } });
    t.host.reveal(id);
    vi.advanceTimersByTime(1100);
    expect(t.results(id)).toMatchObject({ revealed: true, data: { revealed: true, correctCount: 1 } });
    expect((t.host.engage!.activity(id)!.def as { correct: number[] }).correct).toEqual([1]);
  });

  it("auto reveal when answers lock; Stop sweeps unstamped answers", async () => {
    const t = mk();
    const id = quiz(t, { reveal: "auto" });
    await t.host.start(id);
    // An answer that arrived without a stamp yet (written with the bridge not looking).
    t.host.engage!.doc.getMap(RESPONSES_MAP).set(`${id}|late1`, { rev: 0, at: 1, name: "L", data: { option: 1, elapsedMs: 100 } });
    t.host.engage!.doc.getMap(RESPONSES_MAP).delete(`${id}|stamp|late1`);
    t.host.stop(id);
    expect(stampOf(t.host, id, "late1")).toBeDefined();
    expect(t.host.engage!.activity(id)).toMatchObject({ state: "closed", revealed: true });
  });

  it("an open leaderboard follows revealed quizzes", async () => {
    const t = mk();
    const q = quiz(t);
    const lb = insertActivity(t.editor, "leaderboard")!;
    await t.host.start(q);
    answer(t.host, q, "ana", 1, 0);
    t.host.stop(q);
    vi.advanceTimersByTime(CLOSE_SETTLE_MS + 10);
    await t.host.start(lb);
    vi.advanceTimersByTime(1100);
    expect(t.results(lb)).toMatchObject({ data: { quizzes: 0, rows: [] } });
    t.host.reveal(q);
    vi.advanceTimersByTime(3000);
    expect(t.results(lb)).toMatchObject({ data: { quizzes: 1, rows: [{ rank: 1, name: "ana", points: 1000 }] } });
  });

  it("repaints once a second while a timed quiz is open", async () => {
    const t = mk();
    const id = quiz(t);
    const spy = vi.spyOn(t.editor, "requestRender");
    await t.host.start(id);
    vi.advanceTimersByTime(1100);
    spy.mockClear();
    vi.advanceTimersByTime(TICK_MS * 3);
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3);
    t.host.stop(id);
    vi.advanceTimersByTime(CLOSE_SETTLE_MS + 1100);
    spy.mockClear();
    vi.advanceTimersByTime(TICK_MS * 3);
    expect(spy.mock.calls.length).toBeLessThan(2);
  });

  it("can't start until ready; view says why", async () => {
    const t = mk();
    const id = quiz(t, { correct: [] });
    expect(t.host.getView().activities[0]!.notReady).toBe("Mark a correct answer");
    await t.host.start(id);
    expect(t.host.engage?.activity(id) ?? null).toBeNull();
  });
});

describe("EngageHost: quiz reopen", () => {
  it("start on a stopped quiz with answers does nothing until reset", async () => {
    const t = mk();
    const id = quiz(t);
    await t.host.start(id);
    answer(t.host, id, "p1", 1, 100);
    t.host.stop(id);
    await t.host.start(id);
    expect(t.host.engage!.activity(id)!.state).toBe("closed");
    t.host.reset(id);
    await t.host.start(id);
    expect(t.host.engage!.activity(id)!.state).toBe("open");
  });
});

describe("EngageHost: quiz integrity (review fixes)", () => {
  const pubMap = (t: ReturnType<typeof mk>) => t.host.engage!.doc.getMap<any>("activities");
  const forge = (t: ReturnType<typeof mk>, id: string, patch: Record<string, unknown>) =>
    t.host.engage!.doc.transact(() => pubMap(t).set(id, { ...pubMap(t).get(id), ...patch }), "participant");

  it("a participant's revealed:true never republishes the answers", async () => {
    const t = mk();
    const id = quiz(t);
    await t.host.start(id);
    answer(t.host, id, "p1", 1, 1000);
    t.host.stop(id);
    vi.advanceTimersByTime(CLOSE_SETTLE_MS + 10);
    forge(t, id, { revealed: true });
    // A board edit makes the bridge republish the def.
    t.store.update(id, { props: { def: { ...def(t, id), title: "Edited" } } });
    const pub = t.host.engage!.activity(id)!;
    expect(pub).toMatchObject({ revealed: false, def: { title: "Edited", correct: [] } });
    vi.advanceTimersByTime(1100);
    expect(t.results(id)).toMatchObject({ revealed: false, data: { revealed: false, scores: [] } });
    // The facilitator's reveal is recorded on the board and survives the same forgery the other way.
    t.host.reveal(id);
    expect(t.results(id)).toMatchObject({ revealed: true, data: { revealed: true, correctCount: 1 } });
    forge(t, id, { revealed: false });
    t.store.update(id, { props: { def: { ...def(t, id), title: "Edited again" } } });
    expect(t.host.engage!.activity(id)).toMatchObject({ revealed: true, def: { correct: [1] } });
  });

  it("a rewritten openedAt neither restarts nor shortens the host's clock", async () => {
    const t = mk();
    const id = quiz(t);
    await t.host.start(id);
    vi.advanceTimersByTime(10_000);
    forge(t, id, { openedAt: Date.now() + 60_000 });
    answer(t.host, id, "late", 1, 0); // claims 0 ms at 10 s
    expect(stampOf(t.host, id, "late")).toBe(8000);
    vi.advanceTimersByTime(10_000 + QUIZ_GRACE_MS + 10);
    expect(t.host.engage!.activity(id)!.state).toBe("closed");
  });

  it("starting another activity stops the quiz through the bridge (sweep + auto reveal)", async () => {
    const t = mk();
    const a = quiz(t, { reveal: "auto" });
    const b = quiz(t);
    await t.host.start(a);
    t.host.engage!.doc.getMap(RESPONSES_MAP).set(`${a}|p1`, { rev: 0, at: 1, name: "p1", data: { option: 1, elapsedMs: 100 } });
    t.host.engage!.doc.getMap(RESPONSES_MAP).delete(`${a}|stamp|p1`);
    await t.host.start(b);
    expect(t.host.engage!.activity(a)).toMatchObject({ state: "closed", revealed: true, def: { correct: [1] } });
    expect(stampOf(t.host, a, "p1")).toBeDefined();
    vi.advanceTimersByTime(CLOSE_SETTLE_MS + 10);
    expect(t.results(a)).toMatchObject({ revealed: true, data: { revealed: true, correctCount: 1 } });
  });

  it("ending the session stops an open auto-reveal quiz through the bridge", async () => {
    const t = mk();
    const id = quiz(t, { reveal: "auto" });
    await t.host.start(id);
    answer(t.host, id, "p1", 1, 100);
    const e = t.host.engage!;
    t.host.endSession();
    expect(e.activity(id)).toMatchObject({ state: "closed", revealed: true });
    expect(t.results(id)).toMatchObject({ state: "closed", revealed: true, data: { correctCount: 1 } });
  });
});

describe("EngageHost: Q&A moderation (#138)", () => {
  it("kindOp signs status entries; the card and liveAuth reads ignore ones a participant wrote", async () => {
    const t = mk();
    const id = insertActivity(t.editor, "qa")!;
    t.store.update(id, { props: { def: { ...(t.card(id).props.def as StoredDef), moderation: true } } });
    await t.host.start(id);
    const phone = new EngageDoc(t.host.engage!.doc, "participant");
    const ask = (key: string, qid: string, text: string) => phone.respond(id, key, { t: "q", text }, undefined, { itemId: qid });
    ask("p1", "qmine", "Approve me");
    ask("p2", "qother", "Good one");
    const responses = t.host.engage!.doc.getMap(RESPONSES_MAP);
    responses.set(`${id}|mod|q|qmine`, { rev: 0, at: Date.now(), data: { t: "mod", status: "live" } });
    t.host.kindOp(id, { op: "approve", questionId: "qother" });
    expect((responses.get(`${id}|mod|q|qother`) as { data: { sig?: string } }).data.sig).toMatch(/^[0-9a-f]{32}$/);
    vi.advanceTimersByTime(TICK_MS * 3);
    expect((t.results(id)!.data as { counts: Record<string, number> }).counts).toMatchObject({ pending: 1, live: 1 });
    const s = qaLive(t.host.engage!, id, t.card(id).props.def, t.host.liveAuth())!;
    expect(s.questions.find((q) => q.id === "qmine")!.status).toBe("pending");
    expect(qaLive(phone, id)!.questions.find((q) => q.id === "qmine")!.status).toBe("live"); // phones: display only
  });
});
