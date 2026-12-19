import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { kindContract, createRig } from "./testing";
import { collectResponses } from "./aggregate";
import { getKind, kindLabel } from "./registry";
import { MAX_RESPONDENTS, RESPONSES_MAP } from "./constants";
import { activityCsv } from "./export";
import {
  PointsDef,
  PointsInput,
  PointsResponse,
  PointsResults,
  aggregatePoints,
  checkPointsResponse,
  clampStep,
  pointsFromInput,
  pointsKind,
  rankPoints,
  type PointsDef as Def,
  type PointsResponse as Resp,
} from "./points";
import "./index";

kindContract(pointsKind);

const def = (over: Partial<Def> = {}): Def =>
  PointsDef.parse({
    kind: "points",
    title: "Q",
    items: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
      { id: "c", text: "C" },
    ],
    ...over,
  });
const entry = (key: string, points: Record<string, number>, at = 1) => ({ key, env: { rev: 0, at, data: { points } as Resp } });

describe("points schema", () => {
  it("is registered as a production kind", () => {
    expect(getKind("points")).toBe(pointsKind);
  });

  it("defaults: 3 items, total 100, step 10, optional spend, anonymous", () => {
    const d = pointsKind.defaults();
    expect(PointsDef.safeParse(d).success).toBe(true);
    expect(d.items).toHaveLength(3);
    expect(d).toMatchObject({ total: 100, step: 10, mustSpendAll: false, anonymous: true });
    expect(new Set(d.items.map((i) => i.id)).size).toBe(3);
  });

  it("PointsDef rejects bad defs", () => {
    const base = def();
    const bad: unknown[] = [
      { ...base, items: base.items.slice(0, 1) },
      { ...base, items: Array.from({ length: 11 }, (_, i) => ({ id: `i${i}`, text: `T${i}` })) },
      { ...base, items: [{ id: "a", text: "" }, { id: "b", text: "B" }] },
      { ...base, items: [{ id: "a", text: "x".repeat(81) }, { id: "b", text: "B" }] },
      { ...base, total: 9 },
      { ...base, total: 1001 },
      { ...base, total: 50.5 },
      { ...base, step: 7 },
      { ...base, total: 20, step: 25 },
      { ...base, items: [{ id: "a", text: "A" }, { id: "a", text: "B" }] },
      { ...base, items: [{ id: "a", text: "A", color: "mauve" }, { id: "b", text: "B" }] },
      { ...base, items: [{ id: "a|b", text: "A" }, { id: "b", text: "B" }] },
    ];
    for (const b of bad) expect(PointsDef.safeParse(b).success, JSON.stringify(b).slice(0, 80)).toBe(false);
  });

  it("PointsResponse rejects bad data", () => {
    const bad: unknown[] = [
      { points: { a: -1 } },
      { points: { a: 1.5 } },
      { points: { a: NaN } },
      { points: { a: 1001 } },
      { points: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, 1])) },
      { points: { "a|b": 1 } },
      { points: { "a b": 1 } },
      "x",
      [],
      { points: [] },
    ];
    for (const b of bad) expect(PointsResponse.safeParse(b).success, JSON.stringify(b)).toBe(false);
    expect(PointsResponse.safeParse({ points: { a: 0, b: 1000 } }).success).toBe(true);
  });

  it("checkPointsResponse", () => {
    const d = def();
    expect(checkPointsResponse(d, { points: { a: 60, b: 40 } })).toMatchObject({ ok: true, spent: 100 });
    expect(checkPointsResponse(d, { points: { a: 30 } })).toMatchObject({ ok: true, spent: 30 });
    expect(checkPointsResponse(def({ mustSpendAll: true }), { points: { a: 30 } })).toMatchObject({ ok: false, reason: "incomplete" });
    expect(checkPointsResponse(d, { points: { a: 60, b: 50 } })).toMatchObject({ ok: false, reason: "over" });
    expect(checkPointsResponse(d, { points: {} })).toMatchObject({ ok: false, reason: "empty" });
    expect(checkPointsResponse(d, { points: { a: 0, b: 0 } })).toMatchObject({ ok: false, reason: "empty" });
    expect(checkPointsResponse(d, { points: { a: 10, zz: 5 } })).toMatchObject({ ok: false, reason: "unknown", unknown: "zz" });
    expect(checkPointsResponse(d, { points: { a: 10, zz: 5 } }, { lenient: true })).toEqual({ ok: true, points: { a: 10 }, spent: 10 });
    expect(checkPointsResponse(d, { points: { zz: 5 } }, { lenient: true })).toMatchObject({ ok: false, reason: "empty" });
    const ok = checkPointsResponse(d, { points: { a: 10, b: 0 } });
    expect(ok.ok && ok.points).toEqual({ a: 10 });
  });

  it("card label follows the total", () => {
    expect(kindLabel(pointsKind, def())).toBe("100 points");
    expect(kindLabel(pointsKind, def({ total: 30 }))).toBe("30 points");
  });

  it("check hook messages", () => {
    const d = def({ mustSpendAll: true });
    expect(pointsKind.check!(d, { points: {} })).toBe("place at least 1 point");
    expect(pointsKind.check!(d, { points: { a: 120 } })).toBe("over the budget of 100 points (got 120)");
    expect(pointsKind.check!(d, { points: { a: 70 } })).toBe("this activity needs all 100 points placed (got 70)");
    expect(pointsKind.checkSubmit!(d, { points: { x: 1 } })).toMatch(/unknown item "x"; items are a, b, c/);
    expect(pointsKind.checkSubmit!(d, { points: { a: 100, x: 1 } })).toMatch(/unknown item "x"/);
    expect(pointsKind.check!(d, { points: { a: 100 } })).toBe(true);
    // Reading is lenient about removed items: the rest of the answer still counts.
    expect(pointsKind.check!(d, { points: { a: 100, x: 1 } })).toBe(true);
    expect(pointsKind.check!(d, { points: { x: 1 } })).toMatch(/unknown item "x"/);
  });
});

describe("points aggregate", () => {
  it("no responses: zeros", () => {
    const r = aggregatePoints(def(), []);
    expect(r).toEqual({
      respondents: 0, total: 100, unspentAvg: 0,
      items: [{ id: "a", sum: 0, avg: 0, givers: 0 }, { id: "b", sum: 0, avg: 0, givers: 0 }, { id: "c", sum: 0, avg: 0, givers: 0 }],
    });
  });

  it("sums, averages, givers, unspent, 1-decimal rounding", () => {
    const r = aggregatePoints(def(), [entry("p1", { a: 60, b: 40 }), entry("p2", { a: 100 }), entry("p3", { c: 90 })]);
    expect(r.respondents).toBe(3);
    expect(r.items).toEqual([
      { id: "a", sum: 160, avg: 53.3, givers: 2 },
      { id: "b", sum: 40, avg: 13.3, givers: 1 },
      { id: "c", sum: 90, avg: 30, givers: 1 },
    ]);
    expect(r.unspentAvg).toBe(3.3);
    expect(PointsResults.safeParse(r).success).toBe(true);
  });

  it("counts the known items of an answer that names a removed item", () => {
    const d = def();
    const r = aggregatePoints({ ...d, items: d.items.slice(0, 2) }, [entry("p1", { a: 30, c: 70 }), entry("p2", { b: 50 })]);
    expect(r.respondents).toBe(2);
    expect(r.items).toEqual([
      { id: "a", sum: 30, avg: 15, givers: 1 },
      { id: "b", sum: 50, avg: 25, givers: 1 },
    ]);
  });

  it("ignores over-budget, all-zero and only-unknown-item answers", () => {
    const r = aggregatePoints(def(), [entry("p1", { a: 120 }), entry("p2", { a: 0 }), entry("p3", { gone: 10 }), entry("p4", { b: 50 })]);
    expect(r.respondents).toBe(1);
    expect(r.items.find((i) => i.id === "b")!.sum).toBe(50);
  });

  it("an item removed from the def drops out of the results", () => {
    const d = def();
    const r = aggregatePoints({ ...d, items: d.items.slice(0, 2) }, [entry("p1", { a: 10, b: 10 })]);
    expect(r.items.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("counts at most MAX_RESPONDENTS, the same set for any order", () => {
    const es = Array.from({ length: MAX_RESPONDENTS + 1 }, (_, i) => entry(`p${String(i).padStart(3, "0")}`, i === 0 ? { a: 100 } : { b: 10 }));
    const r1 = aggregatePoints(def(), es);
    const r2 = aggregatePoints(def(), [...es].reverse());
    expect(r1.respondents).toBe(MAX_RESPONDENTS);
    expect(r1).toEqual(r2);
  });
});

describe("points through the response reader", () => {
  const read = (d: Def, values: Record<string, unknown>, revision = 0) => {
    const doc = new Y.Doc();
    const m = doc.getMap<unknown>(RESPONSES_MAP);
    for (const [k, v] of Object.entries(values)) m.set(`act|${k}`, v);
    return collectResponses(m, "act", pointsKind, d, revision);
  };

  it("drops stale revisions, malformed and over-budget answers", () => {
    const d = def();
    const c = read(d, {
      p1: { rev: 0, at: 1, data: { points: { a: 50 } } },
      p2: { rev: 1, at: 1, data: { points: { a: 50 } } },
      p3: { rev: 0, at: 1, data: { points: { a: 500 } } },
      p4: { rev: 0, at: 1, data: "bad" },
      p5: { rev: 0, at: 1, data: { points: { a: -3 } } },
    });
    expect(c.responses.map((r) => r.key)).toEqual(["p1"]);
    expect(aggregatePoints(d, c.responses as never).respondents).toBe(1);
  });

  it("keeps an answer that names an item removed after it was sent", () => {
    const d = def();
    const c = read(d, { p1: { rev: 0, at: 1, data: { points: { a: 40, gone: 20 } } } });
    expect(c.responses.map((r) => r.key)).toEqual(["p1"]);
    expect(aggregatePoints(d, c.responses as never).items[0]).toEqual({ id: "a", sum: 40, avg: 40, givers: 1 });
  });
});

describe("rankPoints, export, input", () => {
  it("sorts by sum, ties keep def order and share a rank", () => {
    const d = def();
    const r = aggregatePoints(d, [entry("p1", { b: 30, c: 30, a: 10 })]);
    const ranked = rankPoints(d, r);
    expect(ranked.map((x) => [x.id, x.rank])).toEqual([["b", 1], ["c", 1], ["a", 3]]);
    expect(ranked[0]!.color).toBe("green");
  });

  it("drops rows for missing items and zero-fills new items", () => {
    const d = def();
    const r = { respondents: 1, total: 100, unspentAvg: 0, items: [{ id: "zz", sum: 100, avg: 100, givers: 1 }] };
    const ranked = rankPoints(d, r);
    expect(ranked.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(ranked.every((x) => x.sum === 0 && x.rank === 1)).toBe(true);
  });

  it("exportRows: header + one row per item in rank order", () => {
    const d = def({ items: [{ id: "a", text: "A", color: "red" }, { id: "b", text: "B" }] });
    const r = aggregatePoints(d, [entry("p1", { b: 70, a: 30 }), entry("p2", { b: 50 })]);
    const rows = pointsKind.exportRows(d, r);
    expect(rows[0]).toEqual({ text: "Q: 2 responses, 100 points each", color: "grey" });
    expect(rows.slice(1)).toEqual([
      { text: "1. B: 60 avg (120 points, 2 people)", color: "green", value: 60 },
      { text: "2. A: 15 avg (30 points, 1 person)", color: "red", value: 15 },
    ]);
    expect(activityCsv(d, r)!.split(/\r?\n/)[0]).toBe("\ufeffrank,item,average,points,people");
  });

  it("MCP input: ids assigned, defaults, refusals", () => {
    const ok = PointsInput.parse({ kind: "points", title: "Q", items: ["Speed", { text: "Mobile", color: "red" }, "  "] });
    const d = PointsDef.parse(pointsFromInput(ok));
    expect(d.items.map((i) => i.text)).toEqual(["Speed", "Mobile"]);
    expect(d.items[1]!.color).toBe("red");
    expect(d).toMatchObject({ total: 100, step: 10, mustSpendAll: false });
    expect(pointsFromInput(PointsInput.parse({ kind: "points", title: "Q", items: ["a", "b"], total: 20 })).step).toBe(10);
    const kept = pointsFromInput(PointsInput.parse({ kind: "points", title: "Q", items: [{ id: "x1", text: "A" }, { id: "x1", text: "B" }] }));
    expect(kept.items[0]!.id).toBe("x1");
    expect(kept.items[1]!.id).not.toBe("x1");
    expect(clampStep(10, 12)).toBe(10);
    expect(clampStep(50, 30)).toBe(25);
    const bad: unknown[] = [
      { kind: "points", title: "Q", items: ["a"] },
      { kind: "points", title: "Q", items: Array.from({ length: 11 }, (_, i) => `i${i}`) },
      { kind: "points", title: "Q", items: ["Same", "same"] },
      { kind: "points", title: "Q", items: ["a", " "] },
      { kind: "points", title: "Q", items: ["a", "b"], total: 5 },
      { kind: "points", title: "Q", items: ["a", "b"], step: 7 },
      { kind: "points", title: "Q", items: ["a", "b"], total: 20, step: 25 },
    ];
    for (const b of bad) expect(PointsInput.safeParse(b).success, JSON.stringify(b)).toBe(false);
  });
});

describe("points two-doc sync", () => {
  it("publish, respond, snapshot, change, hide, stop, reset", () => {
    const rig = createRig({ participants: 3, def: def() as never });
    rig.startSession();
    rig.open();
    const id = rig.cardId;
    expect(rig.hostA.activity(id)).toMatchObject({ state: "open", revision: 0 });
    rig.parts[0]!.respond(id, rig.keys[0]!, { points: { a: 60, b: 40 } });
    rig.parts[1]!.respond(id, rig.keys[1]!, { points: { a: 100 } });
    rig.parts[2]!.respond(id, rig.keys[2]!, { points: { c: 50 } });
    expect(() => rig.parts[2]!.respond(id, rig.keys[2]!, { points: { c: 500 } })).toThrow(/over the budget/);
    // A malformed answer written straight into the map never counts.
    rig.parts[2]!.doc.getMap(RESPONSES_MAP).set(`${id}|evil`, { rev: 0, at: 1, data: { points: { a: 900 } } });
    rig.bridge("A");
    const snap = () => rig.record()!.results as { respondents: number; hidden: boolean; state: string; data: { items: Array<{ id: string; sum: number }> } } | null;
    expect(snap()!.respondents).toBe(3);
    expect(snap()!.data.items.map((i) => i.sum)).toEqual([160, 40, 50]);

    // Change of mind: count stays 3.
    rig.parts[0]!.respond(id, rig.keys[0]!, { points: { b: 100 } });
    rig.bridge("A");
    expect(snap()!.respondents).toBe(3);
    expect(snap()!.data.items.map((i) => i.sum)).toEqual([100, 100, 50]);

    // Two bridges converge.
    const before = JSON.stringify(snap());
    rig.bridge("B");
    expect(JSON.stringify(snap())).toBe(before);

    rig.hostA.setHidden(id, true);
    rig.bridge("A");
    expect(snap()!.hidden).toBe(true);
    expect(snap()!.data.items.length).toBe(3);

    rig.hostA.close(id);
    rig.bridge("A");
    expect(snap()!.state).toBe("closed");

    rig.hostA.reset(id);
    expect(rig.hostA.activity(id)!.revision).toBe(1);
    rig.parts[1]!.doc.getMap(RESPONSES_MAP).set(`${id}|${rig.keys[1]}`, { rev: 0, at: 9, data: { points: { a: 10 } } });
    rig.open();
    rig.parts[0]!.respond(id, rig.keys[0]!, { points: { a: 10 } });
    rig.bridge("A");
    expect(snap()!.respondents).toBe(1);
  });
});
