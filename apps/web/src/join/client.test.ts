import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createShapeId, KEY } from "@open-board/schema";
import { z } from "zod";
import { CommonDef, EngageDoc, registerKind } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { engageRoomOptions } from "../sync/room";
import { ParticipantClient, type ProviderInit, type ProviderLike } from "./client";
import { cleanupOld, loadOfflineSent, MAX_SEEN, noteSeen, offlineKey, participantKey, participantKeyKey, readSeen, saveOfflineSent, SEEN_KEY } from "./identity";
import * as hostStorage from "../engage/storage";
import { HOST, memoryStorage, TEST_ENGAGE_ID } from "./testing";

const bgDef = CommonDef.extend({ kind: z.literal("testbg") });
const bgKind = { ...testKind, kind: "testbg", def: bgDef, background: () => true, defaults: () => bgDef.parse({ kind: "testbg", title: "Questions" }) };

let off: Array<() => void> = [];
beforeAll(() => {
  off = [registerKind(testKind), registerKind(bgKind as never)];
});
afterAll(() => off.forEach((f) => f()));

const clients: ParticipantClient[] = [];
afterEach(() => {
  clients.splice(0).forEach((c) => c.destroy());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const DAY = 24 * 60 * 60 * 1000;
const ID2 = "OtherEngageId012345678";

class FakeProvider implements ProviderLike {
  connects = 0;
  disconnects = 0;
  destroyed = false;
  signalingConns = [{ connected: true }];
  peersHandler: ((e: { webrtcPeers: string[]; bcPeers: string[] }) => void) | null = null;
  constructor(readonly roomName: string, readonly doc: Y.Doc, readonly init: ProviderInit) {}
  connect() {
    this.connects++;
  }
  disconnect() {
    this.disconnects++;
  }
  destroy() {
    this.destroyed = true;
  }
  on(_ev: "peers", f: (e: { webrtcPeers: string[]; bcPeers: string[] }) => void) {
    this.peersHandler = f;
  }
}

/** Fake timers that leave setImmediate real, so async room setup (crypto.subtle) can finish. */
const fakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
const settle = async (c: ParticipantClient) => {
  for (let i = 0; i < 5000 && !c.provider; i++) await new Promise((r) => setImmediate(r));
  expect(c.provider).not.toBeNull();
  return c.provider as unknown as FakeProvider;
};

function connected(opts: { random?: () => number; doc?: Y.Doc } = {}) {
  const c = new ParticipantClient(TEST_ENGAGE_ID, {
    persist: false,
    storage: memoryStorage(),
    doc: opts.doc,
    random: opts.random ?? (() => 0),
    createProvider: (room, doc, init) => new FakeProvider(room, doc, init),
  });
  clients.push(c);
  return c;
}

describe("participant identity", () => {
  it("creates the participant key once per engage id; it matches KEY", () => {
    const s = memoryStorage();
    const a = participantKey(TEST_ENGAGE_ID, s);
    expect(a).toMatch(KEY);
    expect(participantKey(TEST_ENGAGE_ID, s)).toBe(a);
    expect(s.data.get(participantKeyKey(TEST_ENGAGE_ID))).toBe(a);
    expect(participantKey(ID2, s)).not.toBe(a);
  });

  it("replaces a tampered key", () => {
    const s = memoryStorage();
    for (const bad of ["has|pipe", "", "x".repeat(65), "mod", "<script>"]) {
      s.setItem(participantKeyKey(TEST_ENGAGE_ID), bad);
      const k = participantKey(TEST_ENGAGE_ID, s);
      expect(k).toMatch(KEY);
      expect(k).not.toBe(bad);
    }
  });

  it("keeps the last 20 sessions in the seen list and deletes the local data of dropped and old ones", () => {
    const s = memoryStorage();
    const ids = Array.from({ length: 25 }, (_, i) => `Session${String(i).padStart(15, "0")}`);
    let dropped: string[] = [];
    ids.forEach((id, i) => (dropped = dropped.concat(noteSeen(id, 1000 + i, s))));
    const seen = readSeen(s);
    expect(seen).toHaveLength(MAX_SEEN);
    expect(seen[0]!.id).toBe(ids[24]);
    expect(dropped).toEqual(ids.slice(0, 5));

    const deleted: string[] = [];
    s.setItem(participantKeyKey(ids[10]!), "oldkey");
    const old = cleanupOld(TEST_ENGAGE_ID, { now: 1000 + 8 * DAY, storage: s, deleteDb: (n) => deleted.push(n) });
    expect(old).toHaveLength(MAX_SEEN);
    expect(deleted).toContain(`engage-${ids[10]}`);
    expect(s.getItem(participantKeyKey(ids[10]!))).toBeNull();
    expect(readSeen(s).map((e) => e.id)).toEqual([TEST_ENGAGE_ID]);
  });

  it("shares one seen list with the board's host (#92)", () => {
    expect(noteSeen).toBe(hostStorage.noteSeen);
    expect(readSeen).toBe(hostStorage.readSeen);
    expect(SEEN_KEY).toBe(hostStorage.SEEN_KEY);
  });

  it("offline answers: validated, capped, removed with the session's local data", () => {
    const s = memoryStorage();
    expect(loadOfflineSent(TEST_ENGAGE_ID, s)).toEqual(new Set());
    saveOfflineSent(TEST_ENGAGE_ID, new Set(["shape:abcdef1"]), s);
    expect(loadOfflineSent(TEST_ENGAGE_ID, s)).toEqual(new Set(["shape:abcdef1"]));
    s.setItem(offlineKey(TEST_ENGAGE_ID), JSON.stringify(["<img>", 3, "shape:ok12345", "x".repeat(200)]));
    expect(loadOfflineSent(TEST_ENGAGE_ID, s)).toEqual(new Set(["shape:ok12345"]));
    s.setItem(offlineKey(TEST_ENGAGE_ID), "{bad");
    expect(loadOfflineSent(TEST_ENGAGE_ID, s)).toEqual(new Set());
    saveOfflineSent(TEST_ENGAGE_ID, new Set(), s);
    expect(s.getItem(offlineKey(TEST_ENGAGE_ID))).toBeNull();
    // Old session: its marker goes with its key.
    const old = "Session000000000000001";
    noteSeen(old, 0, s);
    saveOfflineSent(old, new Set(["shape:abcdef1"]), s);
    cleanupOld(TEST_ENGAGE_ID, { now: 8 * DAY, storage: s, deleteDb: () => {} });
    expect(s.getItem(offlineKey(old))).toBeNull();
  });

  it("ignores a malformed seen list", () => {
    const s = memoryStorage();
    s.setItem(SEEN_KEY, '{"not":"a list"}');
    expect(readSeen(s)).toEqual([]);
    s.setItem(SEEN_KEY, '[{"id":"bad","at":1},{"id":"Session000000000000001","at":"x"},null]');
    expect(readSeen(s)).toEqual([]);
  });
});

describe("ParticipantClient", () => {
  it("awareness state is { r: 'p', k } and nothing else", () => {
    const c = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, storage: memoryStorage() });
    clients.push(c);
    expect(c.awareness.getLocalState()).toEqual({ r: "p", k: c.key });
  });

  it("connects with the engage room options, never the id as room name", async () => {
    const c = connected({ random: () => 0.99 });
    const p = await settle(c);
    const opts = await engageRoomOptions(TEST_ENGAGE_ID);
    expect(p.roomName).toBe(opts.roomName);
    expect(p.roomName).not.toContain(TEST_ENGAGE_ID);
    expect(p.init.password).toBe(TEST_ENGAGE_ID);
    expect(p.init.signaling).toEqual(opts.signaling);
    expect(p.init.awareness).toBe(c.awareness);
    expect(p.init.maxConns).toBe(opts.maxConns.participant + 3);
  });

  it("watchdog: no host for 20 s reconnects, the wait doubles, a host resets it", async () => {
    fakeTimers();
    const c = connected();
    const p = await settle(c);
    const step = (ms: number) => vi.advanceTimersByTime(ms);

    step(18_000);
    expect(p.disconnects).toBe(0);
    step(3_000); // 20 s with signaling up
    expect(p.disconnects).toBe(1);
    expect(p.connects).toBe(1);
    expect(c.getView().hostSeen).toBe(false);
    step(38_000);
    expect(p.disconnects).toBe(1);
    step(2_000); // 40 s
    expect(p.disconnects).toBe(2);
    step(80_000);
    expect(p.disconnects).toBe(3);

    // A host appears: backoff resets.
    const other = new Awareness(new Y.Doc());
    other.setLocalState({ r: "h", k: "hostkey" });
    applyAwarenessUpdate(c.awareness, encodeAwarenessUpdate(other, [other.clientID]), "remote");
    step(1_000);
    expect(c.getView().hostSeen).toBe(true);
    removeAwarenessStates(c.awareness, [other.clientID], "remote");
    step(18_000);
    expect(p.disconnects).toBe(3);
    step(3_000);
    expect(p.disconnects).toBe(4);
    other.destroy();
  });

  it("watchdog waits while signaling is down; jitter adds up to 10 s", async () => {
    fakeTimers();
    const c = connected({ random: () => 0.5 });
    const p = await settle(c);
    p.signalingConns = [{ connected: false }];
    vi.advanceTimersByTime(60_000);
    expect(p.disconnects).toBe(0);
    p.signalingConns = [{ connected: true }];
    vi.advanceTimersByTime(24_000);
    expect(p.disconnects).toBe(0);
    vi.advanceTimersByTime(3_000); // 20 s + 5 s jitter
    expect(p.disconnects).toBe(1);
  });

  it("reconnects once on online when alone; pendingOffline lasts until a peer connects", async () => {
    const doc = new Y.Doc();
    const host = new EngageDoc(doc, "host");
    host.startSession("s1", "Talk", HOST);
    const id = createShapeId();
    host.open(id, testKind.examples.def);
    const c = connected({ doc });
    const p = await settle(c);
    c.send({ pick: 1 });
    expect(c.getView().pendingOffline).toBe(true);
    window.dispatchEvent(new Event("online"));
    expect(p.disconnects).toBe(1);
    p.peersHandler!({ webrtcPeers: ["a"], bcPeers: [] });
    expect(c.getView().pendingOffline).toBe(false);
    expect(c.getView().online).toBe(true);
    window.dispatchEvent(new Event("online"));
    expect(p.disconnects).toBe(1); // not alone: no reconnect
  });

  it("late: a start and an open in the same frame are seen live; a join into an open activity is late (#174)", () => {
    const doc = new Y.Doc();
    const c = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc, storage: memoryStorage() });
    clients.push(c);
    const host = new EngageDoc(doc, "host");
    // Two transactions, no frame in between (no flush).
    host.startSession("s1", "Talk", HOST);
    host.open(createShapeId(), testKind.examples.def);
    expect(c.getView().current!.late).toBe(false);

    const doc2 = new Y.Doc();
    Y.applyUpdate(doc2, Y.encodeStateAsUpdate(doc)); // state arrives in one update
    const c2 = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc: doc2, storage: memoryStorage() });
    clients.push(c2);
    expect(c2.getView().current!.late).toBe(true);
    const doc3 = new Y.Doc();
    const c3 = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc: doc3, storage: memoryStorage() });
    clients.push(c3);
    Y.applyUpdate(doc3, Y.encodeStateAsUpdate(doc)); // joins first, then the open state syncs in
    expect(c3.getView().current!.late).toBe(true);
  });

  it("reactions: at most 6 per 3 s", () => {
    fakeTimers();
    const doc = new Y.Doc();
    new EngageDoc(doc, "host").startSession("s1", "Talk", HOST);
    const c = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc, storage: memoryStorage() });
    clients.push(c);
    c.setName("Ann");
    const sent = Array.from({ length: 7 }, () => c.react("👍"));
    expect(sent).toEqual([true, true, true, true, true, true, false]);
    vi.advanceTimersByTime(3_001);
    expect(c.react("🎉")).toBe(true);
    expect(c.react("not an emoji")).toBe(false);
    const items = doc.getArray("reactions").toArray() as Array<{ by: { key: string; name: string; color: string } }>;
    expect(items).toHaveLength(7);
    // Unlinkable: a fresh valid key per reaction, never the participant key, name or color.
    const keys = items.map((r) => r.by.key);
    expect(new Set(keys).size).toBe(7);
    for (const r of items) {
      expect(r.by.key).toMatch(KEY);
      expect(r.by.key).not.toBe(c.key);
      expect(r.by).toEqual({ key: r.by.key, name: "Guest", color: "#8a8f98" });
    }
  });

  it("uses a doc registered by this tab instead of a second provider", async () => {
    const { shareEngageDoc } = await import("../engage/localDocs");
    const doc = new Y.Doc();
    const unshare = shareEngageDoc(TEST_ENGAGE_ID, doc);
    const make = vi.fn();
    const c = new ParticipantClient(TEST_ENGAGE_ID, { storage: memoryStorage(), createProvider: make });
    clients.push(c);
    await new Promise((r) => setTimeout(r, 10));
    expect(c.doc).toBe(doc);
    expect(make).not.toHaveBeenCalled();
    expect(c.getView().hostSeen).toBe(true);
    unshare();
  });

  it("coalesces doc changes into one build and notify per frame; getView is always fresh", () => {
    const doc = new Y.Doc();
    const host = new EngageDoc(doc, "host");
    const c = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc, storage: memoryStorage() });
    clients.push(c);
    const build = vi.spyOn(c as unknown as { build(): unknown }, "build");
    let notified = 0;
    c.subscribe(() => notified++);
    host.startSession("s1", "Talk", HOST);
    const ids = Array.from({ length: 5 }, () => createShapeId());
    for (const id of ids) host.open(id, testKind.examples.def);
    expect(build).not.toHaveBeenCalled();
    expect(notified).toBe(0);
    expect(c.getView().current?.id).toBe(ids[4]);
    expect(build).toHaveBeenCalledOnce();
    c.flush();
    expect(notified).toBe(1);
    expect(build).toHaveBeenCalledOnce();
  });

  it("the 1 s tick rebuilds only when a time-based field changes", () => {
    fakeTimers();
    const c = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, storage: memoryStorage() });
    clients.push(c);
    const build = vi.spyOn(c as unknown as { build(): unknown }, "build");
    vi.advanceTimersByTime(7_000);
    expect(build).not.toHaveBeenCalled();
    expect(c.getView().slow).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(build).toHaveBeenCalledOnce();
    expect(c.getView().slow).toBe(true);
    vi.advanceTimersByTime(11_000);
    expect(build).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1_000);
    expect(c.getView().phase).toBe("unreachable");
    expect(build).toHaveBeenCalledTimes(2);
  });

  it("checks a closed background activity for answers once per revision and close, again when its responses change", () => {
    const doc = new Y.Doc();
    const host = new EngageDoc(doc, "host");
    host.startSession("s1", "Talk", HOST);
    const empty = createShapeId();
    const full = createShapeId();
    const def = { kind: "testbg", title: "Questions", hideResults: false, presenterCanAnswer: false };
    host.open(empty, def as never);
    host.open(full, def as never);
    host.respond(full, "someone", { pick: 1 }, { name: "A", color: "#3b5bdb" });
    host.close(empty);
    host.close(full);
    const c = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc, storage: memoryStorage() });
    clients.push(c);
    const collect = vi.spyOn(c.engage, "collect");
    expect(c.getView().background.map((b) => b.id)).toEqual([full]);
    host.setCurrent(null);
    host.setReactions(false);
    c.flush();
    c.setName("Bo");
    expect(collect).not.toHaveBeenCalled();
    // A late answer reaches the empty one: checked again and shown.
    for (const [k, v] of [...host.responses.entries()]) if (k.startsWith(full)) host.responses.set(empty + k.slice(full.length), v);
    c.flush();
    expect(collect).toHaveBeenCalledTimes(1);
    expect(c.getView().background.map((b) => b.id).sort()).toEqual([empty, full].sort());
  });
});
