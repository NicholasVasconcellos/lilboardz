import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import "./kinds";
import { csvCell } from "./csv";
import {
  MATRIX_EXPORT_MAX_RECORDS, MATRIX_ITEM_COLORS, MATRIX_MAX_SPREAD, MATRIX_PRESETS, MATRIX_PRESET_TABLE, MatrixDef,
  MatrixInput, MatrixResponse, MatrixResults, matrixAggregate, matrixCheck, matrixCsvRows, matrixDefFrom, matrixDefaults,
  matrixExportPlan, matrixExportRows, matrixKind, matrixPreset, matrixQuadrant, matrixSummary,
  type MatrixDef as Def, type MatrixResponse as Resp,
} from "./matrix";
import { activityCsv, planExport } from "./export";
import type { ResponseEntry } from "./registry";
import { createRig, kindContract, recordIsValid } from "./testing";

kindContract(matrixKind);

const base = (): Def => MatrixDef.parse(matrixKind.examples.def);
const ids = ["dark01", "offl01", "tmpl01"];
const e = (key: string, places: Array<[string, number, number]>, name?: string): ResponseEntry<Resp> => ({
  key, env: { rev: 0, at: 1, data: { places }, ...(name !== undefined ? { name } : {}) },
});

describe("matrix def", () => {
  it("defaults parse; presets resolve within caps", () => {
    expect(MatrixDef.safeParse(matrixDefaults()).success).toBe(true);
    for (const p of MATRIX_PRESETS) {
      const d = { ...matrixDefaults(), preset: p, ...matrixPreset(p) };
      expect(MatrixDef.safeParse(d).success, p).toBe(true);
    }
  });
  it("rejects bad defs", () => {
    const d = base();
    const bad: Array<Partial<Def> & Record<string, unknown>> = [
      { items: [] },
      { items: Array.from({ length: 11 }, (_, i) => ({ id: `item${i}a`, text: "x", color: "blue" as const })) },
      { items: [{ id: "abcd", text: "", color: "blue" }] },
      { items: [{ id: "abcd", text: "x".repeat(81), color: "blue" }] },
      { items: [{ id: "abcd", text: "a", color: "blue" }, { id: "abcd", text: "b", color: "red" }] },
      { items: [{ id: "__proto__", text: "a", color: "blue" }] },
      { items: [{ id: "a|bc", text: "a", color: "blue" }] },
      { x: { name: "x".repeat(31), low: "", high: "" } },
      { x: { name: "", low: "", high: "" } },
      { preset: "nope" as never },
      { items: [{ id: "abcd", text: "a", color: "purple" as never }] },
    ];
    for (const b of bad) expect(MatrixDef.safeParse({ ...d, ...b }).success, JSON.stringify(b).slice(0, 60)).toBe(false);
  });
});

describe("matrixDefFrom", () => {
  it("cleans, caps, drops empty items, assigns ids and cycling colors, fills preset", () => {
    const d = matrixDefFrom({
      kind: "matrix", title: " Q\u0000‮ ", items: ["a\u0007", "", "  ", "y".repeat(100), { text: "c", color: "red" }],
    });
    expect(d.title).toBe("Q");
    expect(d.items.map((i) => i.text)).toEqual(["a", "y".repeat(80), "c"]);
    expect(d.items.map((i) => i.color)).toEqual([MATRIX_ITEM_COLORS[0], MATRIX_ITEM_COLORS[1], "red"]);
    expect(new Set(d.items.map((i) => i.id)).size).toBe(3);
    expect(d.preset).toBe("prioritization");
    expect(d.x).toEqual(MATRIX_PRESET_TABLE.prioritization.x);
    expect(d.quadrants.tl).toBe("Quick wins");
  });
  it("switches to custom when labels differ from the preset; keeps preset when equal", () => {
    expect(matrixDefFrom({ kind: "matrix", title: "Q", items: ["a"], quadrants: { topLeft: "Mine" } }).preset).toBe("custom");
    expect(matrixDefFrom({ kind: "matrix", title: "Q", items: ["a"], preset: "risk", xAxis: { name: "Likelihood" } }).preset).toBe("risk");
  });
  it("custom with axis names", () => {
    const d = matrixDefFrom({ kind: "matrix", title: "Q", items: ["a"], preset: "custom", xAxis: { name: "Price", low: "Cheap" }, yAxis: { name: "Fit" } });
    expect(d.x).toEqual({ name: "Price", low: "Cheap", high: "High" });
    expect(d.quadrants).toEqual({ tl: "", tr: "", bl: "", br: "" });
  });
  it("throws on no items and custom without axis names", () => {
    expect(() => matrixDefFrom({ kind: "matrix", title: "Q", items: ["", " "] })).toThrow(/1 to 10 items/);
    expect(() => matrixDefFrom({ kind: "matrix", title: "Q", items: ["a"], preset: "custom" })).toThrow(/xAxis.name/);
  });
  it("quadrants in stored or friendly spelling; unknown keys are refused", () => {
    expect(MatrixInput.parse({ kind: "matrix", title: "Q", items: ["a"], quadrants: { tl: "Mine" } }).quadrants).toEqual({ tl: "Mine" });
    expect(matrixDefFrom({ kind: "matrix", title: "Q", items: ["a"], quadrants: { tl: "Mine" } }).quadrants.tl).toBe("Mine");
    expect(MatrixInput.safeParse({ kind: "matrix", title: "Q", items: ["a"], quadrants: { nope: "x" } }).success).toBe(false);
  });
  it("keeps valid given ids", () => {
    const d = matrixDefFrom({ kind: "matrix", title: "Q", items: [{ id: "keep01", text: "a" }, { id: "keep01", text: "b" }] });
    expect(d.items[0]!.id).toBe("keep01");
    expect(d.items[1]!.id).not.toBe("keep01");
  });
});

describe("matrix response and results schemas", () => {
  it("response accepts 1..10 places, rejects bad values", () => {
    expect(MatrixResponse.safeParse({ places: [["abcd", 0, 100]] }).success).toBe(true);
    const bad = [
      { places: [] },
      { places: Array.from({ length: 11 }, () => ["abcd", 1, 1]) },
      { places: [["abcd", 100.5, 1]] },
      { places: [["abcd", -1, 1]] },
      { places: [["abcd", 1, 101]] },
      { places: [["abcd", "1", 1]] },
      { places: [["abcd", 1, 1, 1]] },
      { places: { abcd: [1, 1] } },
    ];
    for (const b of bad) expect(MatrixResponse.safeParse(b).success, JSON.stringify(b)).toBe(false);
  });
  it("results: accepts aggregate output, rejects bad snapshots", () => {
    const d = { ...base(), anonymous: false };
    const r = matrixAggregate(d, [e("a", [["dark01", 1, 2]], "Ann")]);
    expect(MatrixResults.safeParse(r).success).toBe(true);
    const item = r.items[0]!;
    expect(MatrixResults.safeParse({ ...r, items: [{ ...item, dots: [[1, 2, 1]] }] }).success).toBe(false);
    expect(MatrixResults.safeParse({ ...r, who: undefined }).success).toBe(false);
    expect(MatrixResults.safeParse({ ...r, items: [{ ...item, dots: Array.from({ length: 51 }, () => [1, 1, 0]) }] }).success).toBe(false);
    expect(MatrixResults.safeParse({ ...r, items: Array.from({ length: 11 }, () => item) }).success).toBe(false);
    expect(MatrixResults.safeParse({ ...r, items: [{ ...item, x: 100.1 }] }).success).toBe(false);
  });
  it("worst-case snapshot is under 10 000 characters", () => {
    const worst = {
      kind: "matrix", respondents: 200,
      items: Array.from({ length: 10 }, (_, i) => ({
        id: `item${i}abcdefg`.slice(0, 12), n: 200, x: 33.3, y: 66.7, sx: 12.3, sy: 45.6,
        dots: Array.from({ length: 50 }, (_, j) => [100, 100, j]),
      })),
      who: Array.from({ length: 50 }, () => "x".repeat(24)),
    };
    expect(MatrixResults.safeParse(worst).success).toBe(true);
    expect(JSON.stringify(worst).length).toBeLessThan(10_000);
  });
});

describe("matrix aggregate", () => {
  it("empty: every item n 0, x null", () => {
    const r = matrixAggregate(base(), []);
    expect(r.respondents).toBe(0);
    for (const it of r.items) expect(it).toMatchObject({ n: 0, x: null, y: null, sx: 0, sy: 0, dots: [] });
  });
  it("mean, population sd, rounding", () => {
    const r = matrixAggregate(base(), [e("a", [["dark01", 0, 1]]), e("b", [["dark01", 50, 2]]), e("c", [["dark01", 100, 2]])]);
    expect(r.items[0]).toMatchObject({ n: 3, x: 50, sx: 40.8, y: 1.7 });
  });
  it("skipped items lower only that item's n", () => {
    const r = matrixAggregate(base(), [e("a", [["dark01", 1, 1], ["offl01", 2, 2]]), e("b", [["dark01", 3, 3]])]);
    expect(r.respondents).toBe(2);
    expect(r.items.map((i) => i.n)).toEqual([2, 1, 0]);
  });
  it("deleted ids ignored; only-deleted response is not a respondent; repeated id: first wins", () => {
    const r = matrixAggregate(base(), [e("a", [["gone01", 1, 1]]), e("b", [["dark01", 10, 10], ["dark01", 90, 90], ["gone01", 5, 5]])]);
    expect(r.respondents).toBe(1);
    expect(r.items[0]).toMatchObject({ n: 1, x: 10, y: 10 });
  });
  it("malformed data is skipped", () => {
    const bad = [{ key: "z", env: { rev: 0, at: 1, data: { places: "x" } } }, { key: "y", env: null }] as unknown as ResponseEntry<Resp>[];
    expect(() => matrixAggregate(base(), bad)).not.toThrow();
    expect(matrixAggregate(base(), bad).respondents).toBe(0);
  });
  it("order-independent", () => {
    const rs = [e("c", [["dark01", 5, 6]]), e("a", [["dark01", 9, 1], ["tmpl01", 3, 3]]), e("b", [["offl01", 1, 1]])];
    expect(matrixAggregate(base(), rs)).toEqual(matrixAggregate(base(), [...rs].reverse()));
  });
  it("anonymous: no who, 2-member dots sorted by x then y even with names", () => {
    const r = matrixAggregate(base(), [e("a", [["dark01", 50, 9]], "Ann"), e("b", [["dark01", 10, 5]], "Bob"), e("c", [["dark01", 50, 1]], "Cy")]);
    expect(r.who).toBeUndefined();
    expect(r.items[0]!.dots).toEqual([[10, 5], [50, 1], [50, 9]]);
    expect(JSON.stringify(r)).not.toMatch(/Ann|Bob/);
  });
  it("named: who cleaned and cut, Guest for empty, indexes match", () => {
    const d = { ...base(), anonymous: false };
    const r = matrixAggregate(d, [e("a", [["dark01", 1, 1]], "A\u0000nn" + "x".repeat(40)), e("b", [["dark01", 2, 2], ["offl01", 3, 3]], " ")]);
    expect(r.who).toEqual(["Ann" + "x".repeat(21), "Guest"]);
    expect(r.items[0]!.dots).toEqual([[1, 1, 0], [2, 2, 1]]);
    expect(r.items[1]!.dots).toEqual([[3, 3, 1]]);
    expect(MatrixResults.safeParse(r).success).toBe(true);
  });
  it("60 respondents: n 60, 50 dots, 50 names; sample is the first 50 keys", () => {
    const d = { ...base(), anonymous: false };
    const rs = Array.from({ length: 60 }, (_, i) => e(`k${String(i).padStart(2, "0")}`, [["dark01", i, i]], `P${i}`));
    const r = matrixAggregate(d, rs.reverse());
    expect(r.items[0]!.n).toBe(60);
    expect(r.items[0]!.dots).toHaveLength(MATRIX_MAX_SPREAD);
    expect(r.who).toHaveLength(50);
    expect(r.who![0]).toBe("P0");
    expect(r.who![49]).toBe("P49");
  });
  it("showSpread off: no dots, no who", () => {
    const d = { ...base(), anonymous: false, showSpread: false };
    const r = matrixAggregate(d, [e("a", [["dark01", 1, 1]], "Ann")]);
    expect(r.who).toBeUndefined();
    expect(r.items.every((i) => i.dots === undefined)).toBe(true);
  });
});

describe("matrix helpers", () => {
  it("quadrant boundaries", () => {
    expect(matrixQuadrant(50, 50)).toBe("tr");
    expect(matrixQuadrant(49, 50)).toBe("tl");
    expect(matrixQuadrant(50, 49)).toBe("br");
    expect(matrixQuadrant(0, 0)).toBe("bl");
  });
  it("check: repeated ids and no current items are refused", () => {
    const d = base();
    expect(matrixCheck(d, { places: [["dark01", 1, 1]] })).toBe(true);
    expect(matrixCheck(d, { places: [["dark01", 1, 1], ["dark01", 2, 2]] })).toMatch(/once/);
    expect(matrixCheck(d, { places: [["gone01", 1, 1]] })).toMatch(/none/);
    expect(matrixCheck(d, { places: [["gone01", 1, 1], ["dark01", 2, 2]] })).toBe(true);
  });
  it("requireAll: new answers must place every item (reading still keeps partial ones)", () => {
    const d = { ...base(), requireAll: true };
    const all = d.items.map((it) => [it.id, 10, 10] as [string, number, number]);
    expect(matrixKind.checkSubmit!(d, { places: [["dark01", 1, 1]] })).toMatch(/every item/);
    expect(matrixKind.checkSubmit!(d, { places: all })).toBe(true);
    expect(matrixKind.checkSubmit!({ ...d, requireAll: false }, { places: [["dark01", 1, 1]] })).toBe(true);
    expect(matrixCheck(d, { places: [["dark01", 1, 1]] })).toBe(true);
    const rig = createRig({ def: d as unknown as Record<string, unknown> });
    rig.startSession();
    rig.open();
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { places: [["dark01", 1, 1]] })).toThrow(/every item/);
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { places: all })).not.toThrow();
  });
  it("exportRows: quadrant label and numbers; no answers; empty label omitted", () => {
    const d = { ...base(), quadrants: { ...base().quadrants, tr: "" } };
    const r = matrixAggregate(d, [e("a", [["dark01", 10, 90], ["offl01", 80, 70]])]);
    const rows = matrixExportRows(d, r);
    expect(rows[0]).toEqual({ text: "Dark mode: Quick wins (Effort 10, Impact 90, 1 answer)", color: "blue" });
    expect(rows[1]!.text).toBe("Offline export (Effort 80, Impact 70, 1 answer)");
    expect(rows[2]!.text).toBe("Templates: no answers");
  });
  it("csvRows: header uses axis names; formula cells are neutralized", () => {
    const d = { ...base(), items: [{ id: "dark01", text: "=SUM(A1)", color: "blue" as const }] };
    const r = matrixAggregate(d, [e("a", [["dark01", 10, 90]])]);
    const rows = matrixCsvRows(d, r);
    expect(rows[0]).toEqual(["item", "answers", "Effort", "Impact", "Effort spread", "Impact spread", "quadrant"]);
    expect(rows[1]).toEqual(["=SUM(A1)", "1", "10", "90", "0", "0", "Quick wins"]);
    expect(csvCell(rows[1]![0])).toBe("'=SUM(A1)");
    const csv = activityCsv(d, r)!;
    expect(csv).toContain("'=SUM(A1)");
  });
  it("summary: results, zero, hidden", () => {
    const d = base();
    const r = matrixAggregate(d, [e("a", [["dark01", 62, 80]])]);
    expect(matrixSummary(d, r)).toContain("1, Dark mode: Effort 62 of 100, Impact 80 of 100, Big bets");
    expect(matrixSummary(d, r)).toContain("1 answer");
    expect(matrixSummary(d, matrixAggregate(d, []))).toMatch(/No answers yet/);
    expect(matrixSummary(d, r, true)).toBe("2x2 matrix: Which ideas first?. Results hidden. 1 answer.");
  });
});

describe("matrix export plan", () => {
  const stickies = (p: ReturnType<typeof matrixExportPlan>) => p.shapes.filter((s) => s.type === "sticky");
  it("sticky centers follow averages, clamped inside the plot", () => {
    const d = base();
    const r = matrixAggregate(d, [e("a", [["dark01", 0, 0], ["offl01", 100, 100], ["tmpl01", 50, 50]])]);
    const p = matrixExportPlan(d, r);
    const [a, b, c] = stickies(p);
    expect([a!.x, a!.y]).toEqual([140, 1060 - 140]);
    expect([b!.x, b!.y]).toEqual([1100 - 140, 100]);
    expect([c!.x + 70, c!.y + 70]).toEqual([620, 580]);
    expect(p.frame).toEqual({ w: 1200, h: 1200, name: "Which ideas first?" });
  });
  it("items at the same average are offset", () => {
    const d = base();
    const r = matrixAggregate(d, [e("a", [["dark01", 50, 50], ["offl01", 50, 50]])]);
    const [a, b] = stickies(matrixExportPlan(d, r));
    expect([b!.x - a!.x, b!.y - a!.y]).toEqual([28, 28]);
  });
  it("unplaced items go to a row and the frame grows; empty quadrant labels make no text", () => {
    const d = { ...base(), quadrants: { tl: "", tr: "", bl: "", br: "" } };
    const p = matrixExportPlan(d, matrixAggregate(d, [e("a", [["dark01", 10, 10]])]));
    expect(p.frame.h).toBe(1400);
    const texts = p.shapes.filter((s) => s.type === "text").map((s) => (s.props as { text: string }).text);
    expect(texts).toContain("Not placed");
    expect(texts).not.toContain("");
    expect(texts).toHaveLength(6 + 1);
    expect(stickies(p).filter((s) => s.y >= 1150)).toHaveLength(2);
  });
  it("never more than the record cap; null results still give a frame with axes", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: `item${i}x`, text: `I${i}`, color: "blue" as const }));
    const d = { ...base(), items };
    const p = matrixExportPlan(d, null);
    expect(p.shapes.length + 1).toBeLessThanOrEqual(MATRIX_EXPORT_MAX_RECORDS);
    expect(p.shapes.filter((s) => s.type === "arrow")).toHaveLength(4);
    expect(stickies(p)).toHaveLength(10);
    expect(p.frame.h).toBe(1560);
    const full = matrixExportPlan(d, matrixAggregate(d, [e("a", items.map((it, i) => [it.id, i * 10, i * 10] as [string, number, number]))]));
    expect(full.shapes.length + 1).toBeLessThanOrEqual(MATRIX_EXPORT_MAX_RECORDS);
  });
  it("planExport uses the kind's plan", () => {
    const d = base();
    const p = planExport(d, matrixAggregate(d, [e("a", [["dark01", 1, 1]])]))!;
    expect(p.frame.w).toBe(1200);
  });
});

describe("matrix two-doc sync", () => {
  const live = (over: Partial<Def> = {}) => {
    const rig = createRig({ participants: 3, def: { ...base(), ...over } });
    rig.startSession();
    rig.open();
    return rig;
  };
  type Snap = { respondents: number; hidden: boolean; data: ReturnType<typeof matrixAggregate> };
  const snap = (rig: ReturnType<typeof createRig>) => rig.record()!.results as Snap;
  const send = (rig: ReturnType<typeof createRig>, i: number, places: Array<[string, number, number]>, name = `Person ${i}`) =>
    rig.parts[i]!.respond(rig.cardId, rig.keys[i]!, { places }, { name });

  it("publish, respond, re-send, malformed", () => {
    const rig = live();
    expect(MatrixDef.safeParse(rig.parts[0]!.activity(rig.cardId)!.def).success).toBe(true);
    send(rig, 0, [["dark01", 10, 20]]);
    send(rig, 1, [["dark01", 30, 40]]);
    send(rig, 2, [["dark01", 50, 60]]);
    rig.bridge();
    expect(snap(rig).respondents).toBe(3);
    expect(snap(rig).data.items[0]).toMatchObject({ x: 30, y: 40 });
    send(rig, 2, [["dark01", 80, 90]]);
    rig.bridge();
    expect(snap(rig).data.items[0]).toMatchObject({ n: 3, x: 40, y: 50 });
    const map = rig.parts[0]!.doc.getMap("responses");
    map.set(`${rig.cardId}|evil1`, { rev: 0, at: 1, data: { places: "x" } });
    map.set(`${rig.cardId}|evil2`, { rev: 0, at: 1, data: { places: Array.from({ length: 11 }, () => ["dark01", 1, 1]) } });
    rig.bridge();
    expect(snap(rig).respondents).toBe(3);
    expect(recordIsValid(rig.record())).toBe(true);
  });
  it("reset: old envelopes ignored; new response counts", () => {
    const rig = live();
    send(rig, 0, [["dark01", 10, 20]]);
    rig.bridge();
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    rig.open();
    rig.bridge();
    expect(snap(rig).respondents).toBe(0);
    expect(snap(rig).data.items.every((i) => i.n === 0)).toBe(true);
    send(rig, 1, [["dark01", 1, 1]]);
    rig.bridge();
    expect(snap(rig).respondents).toBe(1);
  });
  it("def edit while open: removed item drops out, new item has n 0", () => {
    const rig = live();
    send(rig, 0, [["dark01", 10, 20], ["offl01", 5, 5]]);
    const d = base();
    rig.setDef(rig.cardId, { ...d, items: [d.items[1]!, { id: "newi01", text: "New", color: "red" }] });
    rig.bridge();
    expect(snap(rig).data.items.map((i) => [i.id, i.n])).toEqual([["offl01", 1], ["newi01", 0]]);
  });
  it("hide keeps writing snapshots; close freezes them; two bridges agree", () => {
    const rig = live();
    rig.hostA.setHidden(rig.cardId, true);
    send(rig, 0, [["dark01", 10, 20]]);
    rig.bridge();
    expect(snap(rig)).toMatchObject({ hidden: true, respondents: 1 });
    rig.bridge("B");
    const a = JSON.stringify(snap(rig));
    rig.hostA.close(rig.cardId);
    rig.bridge();
    const closed = JSON.stringify(snap(rig).data);
    rig.parts[1]!.doc.getMap("responses").set(`${rig.cardId}|late`, { rev: 0, at: 1, data: { places: [["dark01", 99, 99]] } });
    rig.bridge();
    rig.bridge("B");
    expect(JSON.stringify(snap(rig).data)).toBe(closed);
    expect(a).toContain('"respondents":1');
  });
  it("anonymous: no participant name anywhere in the board doc", () => {
    const rig = live();
    send(rig, 0, [["dark01", 10, 20]], "Zelda Secretname");
    rig.bridge();
    const bytes = Y.encodeStateAsUpdate(rig.board);
    expect(new TextDecoder().decode(bytes)).not.toContain("Secretname");
  });
  it("named: names reach the board only with spread on", () => {
    const rig = live({ anonymous: false });
    send(rig, 0, [["dark01", 10, 20]], "Zelda");
    rig.bridge();
    expect(snap(rig).data.who).toEqual(["Zelda"]);
    const off = live({ anonymous: false, showSpread: false });
    send(off, 0, [["dark01", 10, 20]], "Zelda Secretname");
    off.bridge();
    expect(new TextDecoder().decode(Y.encodeStateAsUpdate(off.board))).not.toContain("Secretname");
  });
});
