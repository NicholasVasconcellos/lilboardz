import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { z } from "zod";
import { MAX_RESPONDENTS, MAX_RESPONSE_BYTES, MAX_RESPONSE_KEYS_READ } from "./constants";
import { EngageDoc } from "./doc";
import { registerKind, type ActivityKind } from "./registry";
import { testKind } from "./testkind";
import { CommonDef } from "./types";

const by = { key: "host1", name: "Host", color: "#112233" };
const A = "shape:actAAAAAA";
const def = { kind: "test", title: "Q", anonymous: true, hideResults: false, presenterCanAnswer: false };

const NamesDef = CommonDef.extend({ kind: z.literal("names") });
const namesKind: ActivityKind = {
  kind: "names", label: "Names", def: NamesDef, response: z.object({ v: z.number() }),
  results: z.object({ names: z.array(z.string()) }), keys: "single", canChange: true, liveFields: [],
  defaults: () => NamesDef.parse({ kind: "names", title: "N" }),
  aggregate: (_d, rs) => ({ names: rs.map((r) => r.env.name ?? "-").sort() }),
  exportRows: () => [], examples: { def: NamesDef.parse({ kind: "names", title: "N" }), responses: [] },
};
const BigDef = CommonDef.extend({ kind: z.literal("big") });
const bigKind: ActivityKind = {
  ...namesKind, kind: "big", def: BigDef, results: z.object({ s: z.string() }),
  aggregate: () => ({ s: "x".repeat(70_000) }),
};

const uns: Array<() => void> = [];
beforeAll(() => uns.push(registerKind(testKind), registerKind(namesKind), registerKind(bigKind)));
afterAll(() => uns.forEach((u) => u()));

function setup(d: Record<string, unknown> = def) {
  const e = new EngageDoc(new Y.Doc(), "o");
  e.startSession("sess1", "S", by, 1);
  e.open(A, d as never, 2);
  return e;
}
const put = (e: EngageDoc, k: string, v: unknown) => e.responses.set(`${A}|${k}`, v);

describe("collect and snapshot", () => {
  it("counts valid responses; ignores stale, malformed, wrong shape, oversized, bad keys, other activities", () => {
    const e = setup();
    put(e, "p1", { rev: 0, at: 1, data: { pick: 0 } });
    put(e, "p2", { rev: 0, at: 1, data: { pick: 2 } });
    put(e, "p3", { rev: 1, at: 1, data: { pick: 2 } }); // stale (future) rev
    put(e, "p4", { rev: 0, data: { pick: 2 } }); // malformed
    put(e, "p5", { rev: 0, at: 1, data: { pick: 9 } }); // wrong shape
    put(e, "p6", { rev: 0, at: 1, data: { pick: 1 }, pad: "x".repeat(MAX_RESPONSE_BYTES) }); // oversized
    put(e, "p7|i1", { rev: 0, at: 1, data: { pick: 1 } }); // wrong part count
    put(e, "p 8", { rev: 0, at: 1, data: { pick: 1 } }); // bad key
    e.responses.set("shape:otherOTHER|p9", { rev: 0, at: 1, data: { pick: 1 } });
    put(e, "mod|x", { t: "mod" });
    const c = e.collect(A)!;
    expect(c.respondents).toBe(2);
    expect(c.responses.map((r) => r.key)).toEqual(["p1", "p2"]);
    expect(c.extra).toEqual([{ key: "mod|x", value: { t: "mod" } }]);
    expect(e.snapshot(A)).toEqual({ session: "sess1", rev: 0, state: "open", hidden: false, respondents: 2, data: { counts: [1, 0, 1] } });
  });
  it("same participant twice counts once, last value", () => {
    const e = setup();
    e.respond(A, "p1", { pick: 0 });
    e.respond(A, "p1", { pick: 1 });
    expect(e.snapshot(A)!.data).toEqual({ counts: [0, 1, 0] });
  });
  it("respondent cap is deterministic", () => {
    const keys = Array.from({ length: MAX_RESPONDENTS + 5 }, (_, i) => `p${String(i).padStart(4, "0")}`);
    const run = (order: string[]) => {
      const e = setup();
      for (const k of order) put(e, k, { rev: 0, at: 1, data: { pick: Number(k.slice(1)) % 3 } });
      return e.collect(A)!;
    };
    const a = run(keys);
    const b = run([...keys].reverse());
    expect(a.respondents).toBe(MAX_RESPONDENTS);
    expect(a.capped).toBe(true);
    expect(a.responses.map((r) => r.key)).toEqual(b.responses.map((r) => r.key));
    expect(a.responses.at(-1)!.key).toBe("p0199");
  });
  it("the key read cap counts only this activity's keys, so other activities can't crowd them out", () => {
    const e = setup();
    e.doc.transact(() => {
      for (let i = 0; i <= MAX_RESPONSE_KEYS_READ; i++) e.responses.set(`shape:otherOTHER|q${i}`, 0);
    });
    put(e, "p1", { rev: 0, at: 1, data: { pick: 0 } });
    put(e, "p2", { rev: 0, at: 1, data: { pick: 1 } });
    expect(e.collect(A)!.respondents).toBe(2);
  });
  it("anonymous drops names and colors written by a client", () => {
    const e = setup({ kind: "names", title: "N", anonymous: true });
    put(e, "p1", { rev: 0, at: 1, name: "Eve", color: "#ffffff", data: { v: 1 } });
    expect(e.collect(A)!.responses[0]!.env).toEqual({ rev: 0, at: 1, data: { v: 1 } });
    const n = setup({ kind: "names", title: "N", anonymous: false });
    n.responses.set(`${A}|p1`, { rev: 0, at: 1, name: "Eve", data: { v: 1 } });
    expect(n.snapshot(A)!.data).toEqual({ names: ["Eve"] });
  });
  it("unknown kind: empty collect, null data", () => {
    const e = new EngageDoc(new Y.Doc());
    e.startSession("s", "S", by, 1);
    e.activitiesMap.set(A, { def: { kind: "future" }, state: "open", openedAt: 1, closedAt: null, hideResults: false, revision: 0 });
    put(e, "p1", { rev: 0, at: 1, data: {} });
    expect(e.collect(A)).toEqual({ responses: [], respondents: 0, extra: [], capped: false });
    expect(e.snapshot(A)!.data).toBeNull();
  });
  it("oversized kind results fail closed", () => {
    const e = setup({ kind: "big", title: "B" });
    expect(e.snapshot(A)!.data).toBeNull();
  });
  it("snapshot is byte-identical on two docs with updates in different orders", () => {
    const src = Array.from({ length: 30 }, (_, i) => {
      const d = new Y.Doc();
      new EngageDoc(d).responses.set(`${A}|p${i}`, { rev: 0, at: i, data: { pick: i % 3 } });
      return Y.encodeStateAsUpdate(d);
    });
    const base = setup();
    const baseUpdate = Y.encodeStateAsUpdate(base.doc);
    const build = (order: Uint8Array[]) => {
      const d = new Y.Doc();
      Y.applyUpdate(d, baseUpdate);
      order.forEach((u) => Y.applyUpdate(d, u));
      return JSON.stringify(new EngageDoc(d).snapshot(A));
    };
    expect(build(src)).toBe(build([...src].reverse()));
  });
});
