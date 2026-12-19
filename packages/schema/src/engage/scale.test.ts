import { describe, expect, it } from "vitest";
import { kindContract } from "./testing";
import { getKind } from "./registry";
import "./kinds";
import {
  MAX_SCALE_STATEMENTS,
  SCALE_COLORS,
  SCALE_PRESET_IDS,
  SCALE_PRESETS,
  ScaleDef,
  ScaleResponse,
  ScaleResults,
  aggregateScale,
  applyPreset,
  medianOf,
  normalizeScaleResponse,
  presetOf,
  scaleCsvRows,
  scaleDefaults,
  scaleExportRows,
  scaleFromInput,
  scaleFromList,
  scaleKind,
  scaleResponseInput,
  scaleStructureChanged,
  type ScaleDef as Def,
} from "./scale";
import { MAX_RESPONDENTS } from "./constants";

kindContract(scaleKind);

const base = (over: Partial<Def> = {}): Def =>
  ScaleDef.parse({
    kind: "scale",
    title: "Q",
    statements: [{ id: "a", text: "A" }, { id: "b", text: "B" }],
    ...SCALE_PRESETS.agree,
    ...over,
  });
const stmts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, text: `S${i}` }));
const entries = (rs: unknown[]) => rs.map((data, i) => ({ key: `p${String(i).padStart(3, "0")}`, env: { rev: 0, at: 1, data } }));

describe("scale def", () => {
  it("is registered", () => {
    expect(getKind("scale")).toBe(scaleKind);
  });

  it("defaults: two statements, 5 steps, numbers, agree labels, anonymous", () => {
    const d = scaleDefaults();
    expect(ScaleDef.safeParse(d).success).toBe(true);
    expect(d.statements).toHaveLength(2);
    expect(d).toMatchObject({ steps: 5, style: "numbers", minLabel: "Strongly disagree", maxLabel: "Strongly agree", anonymous: true });
    expect(d.statements[0]!.id).not.toBe(d.statements[1]!.id);
  });

  it("accepts the edges", () => {
    for (const over of [
      { statements: stmts(1) },
      { statements: stmts(6) },
      { steps: 2 },
      { steps: 10 },
      { style: "stars" as const },
      { style: "faces" as const, steps: 5 },
      { minLabel: "", maxLabel: "" },
      { statements: [{ id: "x", text: "" }] },
    ]) {
      expect(ScaleDef.safeParse({ ...base(), ...over }).success, JSON.stringify(over)).toBe(true);
    }
  });

  it("rejects bad defs", () => {
    for (const over of [
      { statements: [] },
      { statements: stmts(7) },
      { steps: 1 },
      { steps: 11 },
      { steps: 2.5 },
      { style: "faces", steps: 6 },
      { statements: [{ id: "a", text: "A" }, { id: "a", text: "B" }] },
      { statements: [{ id: "a-b", text: "A" }] },
      { statements: [{ id: "a", text: "x".repeat(121) }] },
      { minLabel: "x".repeat(41) },
      { statements: [{ id: "a", text: "" }, { id: "b", text: "B" }] },
      { style: "sliders" },
    ]) {
      expect(ScaleDef.safeParse({ ...base(), ...over }).success, JSON.stringify(over)).toBe(false);
    }
  });

  it("presets round trip; any label change is custom", () => {
    for (const id of SCALE_PRESET_IDS) expect(presetOf(applyPreset(base(), id))).toBe(id);
    expect(presetOf({ ...applyPreset(base(), "agree"), minLabel: "Nope" })).toBe("custom");
  });

  it("scaleStructureChanged", () => {
    const d = base();
    expect(scaleStructureChanged(d, { ...d, title: "Other", minLabel: "x" })).toBe(false);
    expect(scaleStructureChanged(d, { ...d, statements: [...d.statements].reverse() })).toBe(false);
    expect(scaleStructureChanged(d, { ...d, statements: d.statements.map((s) => ({ ...s, text: "new" })) })).toBe(false);
    expect(scaleStructureChanged(d, { ...d, steps: 7 })).toBe(true);
    expect(scaleStructureChanged(d, { ...d, statements: [...d.statements, { id: "c", text: "C" }] })).toBe(true);
    expect(scaleStructureChanged(d, { ...d, statements: d.statements.slice(1) })).toBe(true);
  });
});

describe("scale response", () => {
  it("accepts 1 to 6 ratings", () => {
    expect(ScaleResponse.safeParse({ ratings: { a: 1 } }).success).toBe(true);
    expect(ScaleResponse.safeParse({ ratings: Object.fromEntries(stmts(6).map((s) => [s.id, 3])) }).success).toBe(true);
  });
  it("rejects malformed", () => {
    for (const r of [
      { ratings: {} },
      { ratings: Object.fromEntries(stmts(7).map((s) => [s.id, 3])) },
      { ratings: { a: 0 } },
      { ratings: { a: 11 } },
      { ratings: { a: 1.5 } },
      { ratings: { a: "3" } },
      { ratings: [3] },
      JSON.parse('{"ratings":{"__proto__":3}}'),
      null,
      "3",
    ]) {
      expect(ScaleResponse.safeParse(r).success, JSON.stringify(r)).toBe(false);
    }
  });
  it("normalize drops unknown ids and values over steps", () => {
    const d = base({ steps: 3 });
    expect(normalizeScaleResponse(d, { ratings: { a: 2, zz: 1, b: 5 } })).toEqual({ ratings: { a: 2 } });
    expect(normalizeScaleResponse(d, { ratings: { zz: 1 } })).toBeNull();
    expect(normalizeScaleResponse(d, { ratings: { b: 4 } })).toBeNull();
    expect(normalizeScaleResponse(d, "junk")).toBeNull();
  });
  it("scaleFromList", () => {
    const d = base();
    expect(scaleFromList(d, [4, null])).toEqual({ ratings: { a: 4 } });
    expect(scaleFromList(d, [null, 2])).toEqual({ ratings: { b: 2 } });
    expect(scaleFromList(d, [1])).toEqual({ ratings: { a: 1 } });
    expect(() => scaleFromList(d, [1, 2, 3])).toThrow(/more entries/);
    expect(() => scaleFromList(d, [6])).toThrow(/1 to 5/);
    expect(() => scaleFromList(d, [0])).toThrow(/1 to 5/);
    expect(() => scaleFromList(d, [null, null])).toThrow(/at least one/);
  });
  it("responseInput takes positions or ids", () => {
    const d = base();
    expect(scaleResponseInput(d, { ratings: [3, 5] })).toEqual({ ratings: { a: 3, b: 5 } });
    expect(scaleResponseInput(d, { ratings: { b: 1 } })).toEqual({ ratings: { b: 1 } });
    expect(() => scaleResponseInput(d, { ratings: { zz: 1 } })).toThrow(/unknown statement/);
    expect(() => scaleResponseInput(d, { ratings: { a: 9 } })).toThrow(/1 to 5/);
    expect(() => scaleResponseInput(d, { ratings: ["3"] })).toThrow(/1 to 5/);
    expect(() => scaleResponseInput(d, 4)).toThrow(/ratings must be/);
  });
  it("check rejects responses with nothing valid", () => {
    const d = base();
    expect(scaleKind.check!(d, { ratings: { a: 2 } })).toBe(true);
    expect(scaleKind.check!(d, { ratings: { zz: 2 } })).toMatch(/at least one/);
  });
  it("checkSubmit: every rating is for a current statement and fits the steps", () => {
    const d = base();
    expect(scaleKind.checkSubmit!(d, { ratings: { a: 2 } })).toBe(true);
    expect(scaleKind.checkSubmit!(d, { ratings: { a: 2, zz: 2 } })).toMatch(/not in this activity/);
    expect(scaleKind.checkSubmit!(d, { ratings: { a: d.steps + 1 } })).toMatch(/1 to/);
    // Reading is lenient: the valid rating still counts.
    expect(scaleKind.check!(d, { ratings: { a: 2, zz: 2 } })).toBe(true);
  });
});

describe("scale aggregate", () => {
  it("counts, n, skipped, avg, median", () => {
    const d = base();
    const r = aggregateScale(d, entries([{ ratings: { a: 4, b: 5 } }, { ratings: { a: 2 } }, { ratings: { a: 5, b: 1 } }]));
    expect(ScaleResults.safeParse(r).success).toBe(true);
    expect(r.respondents).toBe(3);
    expect(r.statements[0]).toEqual({ id: "a", counts: [0, 1, 0, 1, 1], n: 3, skipped: 0, avg: 3.67, median: 4 });
    expect(r.statements[1]).toEqual({ id: "b", counts: [1, 0, 0, 0, 1], n: 2, skipped: 1, avg: 3, median: 3 });
  });
  it("median x.5 for even n", () => {
    expect(medianOf([0, 0, 1, 1, 0])).toBe(3.5);
    expect(medianOf([2, 0, 0, 0, 0])).toBe(1);
    expect(medianOf([0, 0, 0])).toBeNull();
  });
  it("no responses: zeros and nulls", () => {
    const r = aggregateScale(base(), []);
    expect(r.respondents).toBe(0);
    expect(r.statements[0]).toEqual({ id: "a", counts: [0, 0, 0, 0, 0], n: 0, skipped: 0, avg: null, median: null });
  });
  it("duplicate key keeps the last; malformed ignored; partial kept", () => {
    const d = base();
    const r = aggregateScale(d, [
      { key: "p1", env: { rev: 0, at: 1, data: { ratings: { a: 1 } } } },
      { key: "p1", env: { rev: 0, at: 2, data: { ratings: { a: 5 } } } },
      { key: "p2", env: { rev: 0, at: 1, data: { ratings: { a: 0 } } } },
      { key: "p3", env: { rev: 0, at: 1, data: "junk" } },
      { key: "p4", env: { rev: 0, at: 1, data: { ratings: { a: 3, gone: 2 } } } },
    ]);
    expect(r.respondents).toBe(2);
    expect(r.statements[0]!.counts).toEqual([0, 0, 1, 0, 1]);
  });
  it("removed statement and values over steps are dropped", () => {
    const d = base({ steps: 3, statements: [{ id: "a", text: "A" }] });
    const r = aggregateScale(d, entries([{ ratings: { a: 2, b: 1 } }, { ratings: { a: 5 } }, { ratings: { b: 3 } }]));
    expect(r.respondents).toBe(1);
    expect(r.statements).toEqual([{ id: "a", counts: [0, 1, 0], n: 1, skipped: 0, avg: 2, median: 2 }]);
  });
  it("respondent cap: the lowest sorted keys", () => {
    const es = Array.from({ length: 250 }, (_, i) => ({ key: `k${String(249 - i).padStart(3, "0")}`, env: { rev: 0, at: 1, data: { ratings: { a: i < 50 ? 5 : 1 } } } }));
    const r = aggregateScale(base(), es);
    expect(r.respondents).toBe(MAX_RESPONDENTS);
    // keys k000..k199 are i = 249..50, all rating 1
    expect(r.statements[0]!.counts).toEqual([200, 0, 0, 0, 0]);
  });
  it("order independent", () => {
    const es = entries(Array.from({ length: 30 }, (_, i) => ({ ratings: { a: (i % 5) + 1, ...(i % 3 ? { b: ((i * 7) % 5) + 1 } : {}) } })));
    const a = aggregateScale(base(), es);
    const b = aggregateScale(base(), [...es].reverse());
    expect(b).toEqual(a);
  });
});

describe("scale export", () => {
  it("rows per statement with colors; single rating uses the title", () => {
    const d = base();
    const r = aggregateScale(d, entries([{ ratings: { a: 4 } }, { ratings: { a: 2 } }]));
    const rows = scaleExportRows(d, r);
    expect(rows).toEqual([
      { text: "A: avg 3 of 5 (2 answers)", color: SCALE_COLORS[0] },
      { text: "B: avg - of 5 (0 answers)", color: SCALE_COLORS[1] },
    ]);
    const single = base({ statements: [{ id: "x", text: "" }], title: "Rate us" });
    expect(scaleExportRows(single, aggregateScale(single, entries([{ ratings: { x: 5 } }])))[0]!.text).toBe("Rate us: avg 5 of 5 (1 answer)");
  });
  it("csv rows", () => {
    const d = base({ steps: 3 });
    const rows = scaleCsvRows(d, aggregateScale(d, entries([{ ratings: { a: 3 } }, { ratings: { a: 1, b: 2 } }])));
    expect(rows[0]).toEqual(["statement", "n", "average", "median", "skipped", "count_1", "count_2", "count_3"]);
    expect(rows[1]).toEqual(["A", "2", "2", "2", "0", "1", "0", "1"]);
    expect(rows[2]).toEqual(["B", "1", "2", "2", "1", "0", "1", "0"]);
  });
});

describe("scale MCP input", () => {
  it("preset, overrides, cleaning, ids", () => {
    const d = scaleFromInput(scaleKind.input!.parse({ kind: "scale", title: "Q", statements: ["One", "  ", "Two\u0000"], preset: "ten", steps: 7 }));
    expect(ScaleDef.safeParse(d).success).toBe(true);
    expect(d.statements.map((s) => s.text)).toEqual(["One", "Two"]);
    expect(d).toMatchObject({ steps: 7, style: "numbers", minLabel: "Low", maxLabel: "High", anonymous: true });
    expect(new Set(d.statements.map((s) => s.id)).size).toBe(2);
  });
  it("all empty becomes a single rating", () => {
    const d = scaleFromInput(scaleKind.input!.parse({ kind: "scale", title: "Q", statements: ["", ""] }));
    expect(d.statements).toHaveLength(1);
    expect(d.statements[0]!.text).toBe("");
  });
  it("faces with too many steps fails the def", () => {
    const d = scaleFromInput(scaleKind.input!.parse({ kind: "scale", title: "Q", statements: ["a"], preset: "faces", steps: 8 }));
    expect(ScaleDef.safeParse(d).success).toBe(false);
  });
  it("input rejects more than the cap", () => {
    expect(scaleKind.input!.safeParse({ kind: "scale", title: "Q", statements: Array(MAX_SCALE_STATEMENTS + 1).fill("x") }).success).toBe(false);
  });
});

describe("scale MCP input from a stored def", () => {
  it("keeps statement ids and the preset fields", () => {
    const ex = scaleKind.examples.def;
    const parsed = scaleKind.input!.safeParse(ex);
    expect(parsed.success).toBe(true);
    const d = scaleFromInput(parsed.data!);
    expect(d.statements).toEqual(ex.statements);
    expect(d).toMatchObject({ steps: ex.steps, style: ex.style, minLabel: ex.minLabel, maxLabel: ex.maxLabel });
  });
});
