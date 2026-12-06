import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { z } from "zod";
import { MAX_REACTIONS } from "../collab";
import { MAX_ACTIVITIES, MAX_ACTIVITY_KEYS_READ, MAX_RESPONSE_BYTES, MAX_RESPONSE_KEYS_READ } from "./constants";
import { EngageDoc } from "./doc";
import { registerKind, type ActivityKind } from "./registry";
import { testKind } from "./testkind";
import { CommonDef } from "./types";

const by = { key: "host1", name: "Host", color: "#112233" };
const A = "shape:actAAAAAA";
const B = "shape:actBBBBBB";
const def = { kind: "test", title: "Q", anonymous: true, hideResults: false, presenterCanAnswer: false };

const MultiDef = CommonDef.extend({ kind: z.literal("multi2") });
const multiKind: ActivityKind = {
  kind: "multi2", label: "Two items", def: MultiDef, response: z.object({ t: z.string().max(20) }),
  results: z.object({ n: z.number() }), keys: "multi", maxItems: () => 2, canChange: true, liveFields: ["title"],
  defaults: () => MultiDef.parse({ kind: "multi2", title: "M" }),
  aggregate: (_d, rs) => ({ n: rs.length }), exportRows: () => [],
  examples: { def: MultiDef.parse({ kind: "multi2", title: "M" }), responses: [{ t: "a" }] },
};

const uns: Array<() => void> = [];
beforeAll(() => {
  uns.push(registerKind(testKind), registerKind(multiKind));
});
afterAll(() => uns.forEach((u) => u()));

function setup() {
  const e = new EngageDoc(new Y.Doc(), "o");
  e.startSession("sess1", "  My \u0000session ", by, 100);
  return e;
}

describe("EngageDoc session", () => {
  it("start, read, end", () => {
    const e = setup();
    expect(e.session()).toMatchObject({ id: "sess1", title: "My session", current: null, endedAt: null, reactions: true });
    e.open(A, def, 200);
    e.endSession(300);
    expect(e.session()).toMatchObject({ endedAt: 300, current: null });
    expect(e.activity(A)).toMatchObject({ state: "closed", closedAt: 300 });
  });
  it("malformed session reads as null", () => {
    const e = new EngageDoc(new Y.Doc());
    e.doc.getMap("engage").set("session", { id: "x|y" });
    expect(e.session()).toBeNull();
  });
  it("setReactions", () => {
    const e = setup();
    e.setReactions(false);
    expect(e.session()!.reactions).toBe(false);
  });
});

describe("EngageDoc activities", () => {
  it("open: revision 0, hideResults from def, sets current, closes others", () => {
    const e = setup();
    e.open(A, { ...def, hideResults: true }, 1);
    expect(e.activity(A)).toMatchObject({ revision: 0, hideResults: true, state: "open", openedAt: 1 });
    expect(e.session()!.current).toBe(A);
    e.open(B, def, 2);
    expect(e.activity(A)!.state).toBe("closed");
    expect(e.session()!.current).toBe(B);
  });
  it("open requires a live session and a storable def", () => {
    const e = new EngageDoc(new Y.Doc());
    expect(() => e.open(A, def)).toThrow(/session/);
    const s = setup();
    expect(() => s.open(A, { kind: "test", title: "" } as never)).toThrow();
  });
  it("reopen keeps revision and responses", () => {
    const e = setup();
    e.open(A, def, 1);
    e.respond(A, "p1", { pick: 1 });
    e.close(A, 5);
    e.open(A, def, 9);
    expect(e.activity(A)).toMatchObject({ revision: 0, openedAt: 9, state: "open", closedAt: null });
    expect(e.collect(A)!.respondents).toBe(1);
  });
  it("close, setHidden, republish, remove", () => {
    const e = setup();
    e.open(A, def, 1);
    let writes = 0;
    e.doc.on("update", () => writes++);
    e.republish(A, def);
    expect(writes).toBe(0);
    e.republish(A, { ...def, title: "New" });
    expect((e.activity(A)!.def as { title: string }).title).toBe("New");
    e.setHidden(A, true);
    expect(e.activity(A)!.hideResults).toBe(true);
    e.close(A, 3);
    expect(e.activity(A)).toMatchObject({ state: "closed", closedAt: 3 });
    e.respond.bind(e);
    e.remove(A);
    expect(e.activity(A)).toBeNull();
    expect(e.session()!.current).toBeNull();
  });
  it("reset: throws when open; bumps revision; deletes only this activity's keys", () => {
    const e = setup();
    e.open(B, def, 1);
    e.respond(B, "p1", { pick: 0 });
    e.open(A, def, 2);
    e.respond(A, "p1", { pick: 0 });
    expect(() => e.reset(A)).toThrow(/stop/);
    e.close(A);
    e.reset(A);
    expect(e.activity(A)!.revision).toBe(1);
    expect(e.activity(A)!.state).toBe("closed");
    expect([...e.responses.keys()]).toEqual([`${B}|p1`]);
  });
  it("activities() stops at MAX_ACTIVITIES and sorts by id", () => {
    const e = setup();
    for (let i = 0; i < MAX_ACTIVITIES + 5; i++) {
      e.activitiesMap.set(`shape:act${String(i).padStart(5, "0")}`, { def, state: "closed", openedAt: 1, closedAt: 2, hideResults: false, revision: 0 });
    }
    const list = e.activities();
    expect(list.length).toBe(MAX_ACTIVITIES);
    expect(list[0]!.id).toBe("shape:act00000");
  });
  it("activities() checks at most MAX_ACTIVITY_KEYS_READ ids, invalid ones included", () => {
    const e = setup();
    e.doc.transact(() => {
      for (let i = 0; i < MAX_ACTIVITY_KEYS_READ; i++) e.activitiesMap.set(`shape:aaa${String(i).padStart(5, "0")}`, { junk: true });
    });
    e.open("shape:zzzzzz", def, 1);
    expect(e.activities()).toEqual([]);
    // Same result on another peer with a different insertion order (sorted, not map order).
    const other = new EngageDoc(new Y.Doc());
    Y.applyUpdate(other.doc, Y.encodeStateAsUpdate(e.doc));
    expect(other.activities()).toEqual([]);
    e.doc.transact(() => {
      for (let i = 0; i < 10; i++) e.activitiesMap.delete(`shape:aaa${String(i).padStart(5, "0")}`);
    });
    expect(e.activities().map((a) => a.id)).toEqual(["shape:zzzzzz"]);
  });
  it("activities() is cached until the map changes, also inside a transaction", () => {
    const e = setup();
    e.open(A, def, 1);
    const first = e.activities();
    expect(e.activities()).toEqual(first);
    first.pop(); // callers can't corrupt the cache
    expect(e.activities().length).toBe(1);
    e.doc.transact(() => {
      e.open(B, def, 2);
      expect(e.activities().map((a) => a.id)).toEqual([A, B]);
    });
    e.activitiesMap.delete(A);
    expect(e.activities().map((a) => a.id)).toEqual([B]);
  });
  it("activities() is fresh inside observers added before the first read (remote change)", () => {
    const e = setup();
    const seen: string[][] = [];
    e.subscribe(() => seen.push(e.activities().map((a) => a.id)));
    e.open(A, def, 1);
    const host = new EngageDoc(new Y.Doc(), "h");
    Y.applyUpdate(host.doc, Y.encodeStateAsUpdate(e.doc));
    host.open(B, def, 2);
    Y.applyUpdate(e.doc, Y.encodeStateAsUpdate(host.doc));
    expect(seen.at(-1)).toEqual([A, B]);
  });
});

describe("EngageDoc respond", () => {
  it("writes the envelope with the current revision", () => {
    const e = setup();
    e.open(A, def, 1);
    e.respond(A, "p1", { pick: 2 }, { name: "Ann", color: "#aabbcc" }, { now: 50 });
    expect(e.responses.get(`${A}|p1`)).toEqual({ rev: 0, at: 50, data: { pick: 2 } }); // anonymous: no name
  });
  it("named: name cleaned", () => {
    const e = setup();
    e.open(A, { ...def, anonymous: false }, 1);
    e.respond(A, "p1", { pick: 2 }, { name: " A‮li\u0007ce ", color: "#aabbcc" }, { now: 50 });
    expect(e.responses.get(`${A}|p1`)).toEqual({ rev: 0, at: 50, name: "Alice", color: "#aabbcc", data: { pick: 2 } });
  });
  it("throws when closed, bad key, bad data, oversized", () => {
    const e = setup();
    expect(() => e.respond(A, "p1", { pick: 0 })).toThrow(/not open/);
    e.open(A, def, 1);
    expect(() => e.respond(A, "p|1", { pick: 0 })).toThrow(/key/);
    expect(() => e.respond(A, "mod", { pick: 0 })).toThrow(/key/);
    expect(() => e.respond(A, "p1", { pick: 7 })).toThrow();
    e.close(A);
    expect(() => e.respond(A, "p1", { pick: 0 })).toThrow(/not open/);
    const m = setup();
    m.open(B, { kind: "multi2", title: "M" } as never, 1);
    expect(() => m.respond(B, "p1", { t: "x".repeat(10) }, undefined, { itemId: "i".repeat(65) })).toThrow(/item/);
    expect(MAX_RESPONSE_BYTES).toBeGreaterThan(0);
  });
  it("multi kind: item ids, maxItems, retract", () => {
    const e = setup();
    e.open(B, { kind: "multi2", title: "M" } as never, 1);
    expect(() => e.respond(B, "p1", { t: "a" })).toThrow(/item/);
    e.respond(B, "p1", { t: "a" }, undefined, { itemId: "i1" });
    e.respond(B, "p1", { t: "b" }, undefined, { itemId: "i2" });
    e.respond(B, "p1", { t: "b2" }, undefined, { itemId: "i2" }); // replace is fine
    expect(() => e.respond(B, "p1", { t: "c" }, undefined, { itemId: "i3" })).toThrow(/2 answers/);
    expect(e.myResponses(B, "p1").map((r) => r.key)).toEqual(["p1|i1", "p1|i2"]);
    e.retract(B, "p1", "i1");
    expect(e.myResponses(B, "p1").map((r) => r.key)).toEqual(["p1|i2"]);
  });
  it("myResponses stops scanning item keys after MAX_RESPONSE_KEYS_READ", () => {
    const e = setup();
    e.open(B, { kind: "multi2", title: "M" } as never, 1);
    e.doc.transact(() => {
      for (let i = 0; i < MAX_RESPONSE_KEYS_READ; i++) e.responses.set(`${A}|junk${i}`, 1);
    });
    e.respond(B, "p1", { t: "a" }, undefined, { itemId: "i1" });
    expect(e.responses.has(`${B}|p1|i1`)).toBe(true);
    expect(e.myResponses(B, "p1")).toEqual([]);
  });
});

describe("EngageDoc reactions", () => {
  it("trims to MAX_REACTIONS; onReaction ignores malformed", () => {
    const e = setup();
    const got: string[] = [];
    e.onReaction((r) => got.push(r.emoji));
    for (let i = 0; i < MAX_REACTIONS + 5; i++) e.react("👍", by);
    expect(e.reactions.length).toBe(MAX_REACTIONS);
    e.reactions.push([{ bad: true }]);
    expect(got.length).toBe(MAX_REACTIONS + 5);
    expect(() => e.react("💩", by)).toThrow();
  });
});
