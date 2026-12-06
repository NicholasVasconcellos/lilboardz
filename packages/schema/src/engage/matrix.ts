/**
 * 2x2 matrix activity (plan 07, `kind: "matrix"`): people place up to 10 items on two
 * axes (0..100 each); results are the group's average position per item, plus an
 * optional sample of individual placements ("spread"). Pure; no yjs, no DOM.
 */
import { z } from "zod";
import { Color, type ColorName } from "../colors";
import { randomId } from "../ids";
import { cleanText } from "../text";
import { MAX_ACTIVITY_TITLE, MAX_PARTICIPANT_NAME, MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, ExportPlan, ExportRow, ResponseEntry } from "./registry";
import { CommonDef } from "./types";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MATRIX_MIN_ITEMS = 1;
export const MATRIX_MAX_ITEMS = 10;
export const MATRIX_MAX_ITEM_TEXT = 80;
export const MATRIX_MAX_AXIS_NAME = 30;
export const MATRIX_MAX_AXIS_END = 20;
export const MATRIX_MAX_QUADRANT = 30;
/** Positions are integers 0..MATRIX_SCALE on both axes. x: left to right. y: bottom to top. */
export const MATRIX_SCALE = 100;
export const MATRIX_MID = 50;
/** Individual placements kept per item in the results snapshot. */
export const MATRIX_MAX_SPREAD = 50;
/** Names kept in the snapshot (named activities only), cut to this many code points. */
export const MATRIX_MAX_WHO_NAME = 24;
export const MATRIX_PRESETS = ["prioritization", "urgent-important", "risk", "alignment", "investment", "custom"] as const;
export type MatrixPresetId = (typeof MATRIX_PRESETS)[number];
export const MATRIX_ITEM_COLORS = [
  "blue", "orange", "green", "violet", "red", "light-blue", "pink", "light-green", "yellow", "grey",
] as const satisfies readonly ColorName[];
/** Records created by one export: 1 frame + 4 lines + 2 axis names + 4 end labels + 4 quadrant labels + 10 stickies + 1 "Not placed" label. */
export const MATRIX_EXPORT_MAX_RECORDS = 26;
/** Default card size (page px). */
export const MATRIX_CARD_W = 520;
export const MATRIX_CARD_H = 600;

// ---------------------------------------------------------------------------
// Definition
// ---------------------------------------------------------------------------

export const MATRIX_ITEM_ID = /^[A-Za-z0-9]{4,12}$/;
const ItemId = z.string().regex(MATRIX_ITEM_ID);
const label = (max: number) => z.string().max(max);
const pos = z.number().int().min(0).max(MATRIX_SCALE);

export const MatrixAxis = z.object({
  name: z.string().min(1).max(MATRIX_MAX_AXIS_NAME),
  low: label(MATRIX_MAX_AXIS_END),
  high: label(MATRIX_MAX_AXIS_END),
});
export type MatrixAxis = z.infer<typeof MatrixAxis>;
export const MatrixItem = z.object({ id: ItemId, text: z.string().min(1).max(MATRIX_MAX_ITEM_TEXT), color: Color });
export type MatrixItem = z.infer<typeof MatrixItem>;
export const MatrixQuadrants = z.object({
  tl: label(MATRIX_MAX_QUADRANT),
  tr: label(MATRIX_MAX_QUADRANT),
  bl: label(MATRIX_MAX_QUADRANT),
  br: label(MATRIX_MAX_QUADRANT),
});
export type MatrixQuadrants = z.infer<typeof MatrixQuadrants>;
export type Quadrant = keyof MatrixQuadrants;

export const MatrixDef = CommonDef.extend({
  kind: z.literal("matrix"),
  preset: z.enum(MATRIX_PRESETS),
  x: MatrixAxis,
  y: MatrixAxis,
  /** tl = high y, low x. Empty string = no label. */
  quadrants: MatrixQuadrants,
  items: z
    .array(MatrixItem)
    .min(MATRIX_MIN_ITEMS)
    .max(MATRIX_MAX_ITEMS)
    .refine((a) => new Set(a.map((i) => i.id)).size === a.length, "duplicate item id"),
  showSpread: z.boolean().default(true),
  requireAll: z.boolean().default(false),
});
export type MatrixDef = z.infer<typeof MatrixDef>;

interface PresetEntry {
  x: MatrixAxis;
  y: MatrixAxis;
  quadrants: MatrixQuadrants;
}
const P = (x: [string, string, string], y: [string, string, string], q: [string, string, string, string]): PresetEntry => ({
  x: { name: x[0], low: x[1], high: x[2] },
  y: { name: y[0], low: y[1], high: y[2] },
  quadrants: { tl: q[0], tr: q[1], bl: q[2], br: q[3] },
});

/** Preset axis names, end labels and quadrant labels (our own wording). */
export const MATRIX_PRESET_TABLE: Record<MatrixPresetId, PresetEntry> = {
  prioritization: P(["Effort", "Low", "High"], ["Impact", "Low", "High"], ["Quick wins", "Big bets", "Fill-ins", "Time sinks"]),
  "urgent-important": P(["Urgency", "Not urgent", "Urgent"], ["Importance", "Not important", "Important"], ["Schedule", "Do first", "Drop", "Delegate"]),
  risk: P(["Likelihood", "Unlikely", "Likely"], ["Impact", "Minor", "Severe"], ["Have a plan", "Act now", "Accept", "Monitor"]),
  alignment: P(["Agreement", "Divided", "Aligned"], ["Importance", "Low", "High"], ["Discuss first", "Commit", "Park", "Easy yes"]),
  investment: P(["Cost", "Low", "High"], ["Value", "Low", "High"], ["Bargains", "Strategic bets", "Nice to have", "Avoid"]),
  custom: P(["X axis", "Low", "High"], ["Y axis", "Low", "High"], ["", "", "", ""]),
};

export const MATRIX_PRESET_LABELS: Record<MatrixPresetId, string> = {
  prioritization: "Prioritization",
  "urgent-important": "Urgent / important",
  risk: "Risk",
  alignment: "Alignment",
  investment: "Investment",
  custom: "Custom",
};

/** Axes and quadrant labels of a preset (fresh copies). */
export function matrixPreset(id: MatrixPresetId): PresetEntry {
  const p = MATRIX_PRESET_TABLE[id] ?? MATRIX_PRESET_TABLE.custom;
  return { x: { ...p.x }, y: { ...p.y }, quadrants: { ...p.quadrants } };
}

const sameAxis = (a: MatrixAxis, b: MatrixAxis) => a.name === b.name && a.low === b.low && a.high === b.high;
const sameQuads = (a: MatrixQuadrants, b: MatrixQuadrants) => a.tl === b.tl && a.tr === b.tr && a.bl === b.bl && a.br === b.br;

/** True when the def's axes and quadrant labels equal its preset's (else it is really "custom"). */
export function matchesPreset(d: Pick<MatrixDef, "preset" | "x" | "y" | "quadrants">): boolean {
  const p = MATRIX_PRESET_TABLE[d.preset];
  return !!p && sameAxis(p.x, d.x) && sameAxis(p.y, d.y) && sameQuads(p.quadrants, d.quadrants);
}

export const newItemId = () => randomId(6);

export const MATRIX_DEFAULT_TITLE = "Where does each item belong?";

export function matrixDefaults(): MatrixDef {
  const p = matrixPreset("prioritization");
  return MatrixDef.parse({
    kind: "matrix",
    title: MATRIX_DEFAULT_TITLE,
    preset: "prioritization",
    ...p,
    items: [
      { id: newItemId(), text: "Item 1", color: MATRIX_ITEM_COLORS[0] },
      { id: newItemId(), text: "Item 2", color: MATRIX_ITEM_COLORS[1] },
    ],
    showSpread: true,
    requireAll: false,
    anonymous: true,
    presenterCanAnswer: false,
  });
}

/** Loose input: the editor form and the MCP tool. */
const axisInput = z.object({
  name: z.string().max(200).optional(),
  low: z.string().max(200).optional(),
  high: z.string().max(200).optional(),
});
const quadIn = z.string().max(200);
const itemInput = z.union([
  z.string().max(400),
  z.object({ id: z.string().max(12).optional(), text: z.string().max(400), color: Color.optional() }),
]);

/**
 * MCP `create_activity` member for a matrix: plain item texts and friendly axis fields.
 * A full stored def (axes in `x`/`y`, quadrants as tl/tr/bl/br, items with ids) also fits.
 */
export const MatrixInput = z.object({
  kind: z.literal("matrix"),
  title: z.string().min(1).max(MAX_ACTIVITY_TITLE),
  items: z.array(itemInput).min(MATRIX_MIN_ITEMS).max(MATRIX_MAX_ITEMS).describe("Things people place on the grid (1-10): texts or { text, color }"),
  preset: z.enum(MATRIX_PRESETS).optional().describe("Axis preset, default prioritization (x Effort, y Impact). custom needs xAxis.name and yAxis.name"),
  xAxis: axisInput.optional().describe("{ name, low?, high? }: horizontal axis, low on the left. Overrides the preset"),
  yAxis: axisInput.optional().describe("{ name, low?, high? }: vertical axis, low at the bottom. Overrides the preset"),
  quadrants: z
    .union([
      z.strictObject({ topLeft: quadIn, topRight: quadIn, bottomLeft: quadIn, bottomRight: quadIn }).partial(),
      z.strictObject({ tl: quadIn, tr: quadIn, bl: quadIn, br: quadIn }).partial(),
    ])
    .optional()
    .describe("Quadrant labels { topLeft, topRight, bottomLeft, bottomRight }; empty string = none. Default from the preset"),
  showSpread: z.boolean().optional().describe("Keep up to 50 individual placements per item for hover (default true)"),
  requireAll: z.boolean().optional().describe("People must place every item (default false: items can be skipped)"),
  anonymous: z.boolean().optional(),
  hideResults: z.boolean().optional(),
  presenterCanAnswer: z.boolean().optional(),
  /** Stored-def spellings of xAxis / yAxis. */
  x: axisInput.optional(),
  y: axisInput.optional(),
});
export type MatrixInput = z.infer<typeof MatrixInput>;

const cleanAxis = (a: z.infer<typeof axisInput> | undefined, base: MatrixAxis): MatrixAxis => ({
  name: a?.name !== undefined ? cleanText(a.name, MATRIX_MAX_AXIS_NAME) : base.name,
  low: a?.low !== undefined ? cleanText(a.low, MATRIX_MAX_AXIS_END) : base.low,
  high: a?.high !== undefined ? cleanText(a.high, MATRIX_MAX_AXIS_END) : base.high,
});

/**
 * The one place that builds a def from loose input (editor, MCP): cleans and caps every
 * string, drops empty items, assigns missing ids and cycling colors, fills axes and
 * quadrants from the preset, and switches to "custom" when they differ from it.
 * Throws a plain Error with a short message.
 */
export function matrixDefFrom(input: MatrixInput): MatrixDef {
  const preset: MatrixPresetId = input.preset ?? "prioritization";
  const xIn = input.xAxis ?? input.x;
  const yIn = input.yAxis ?? input.y;
  if (preset === "custom" && !(xIn?.name?.trim() && yIn?.name?.trim())) {
    throw new Error("a custom matrix needs xAxis.name and yAxis.name");
  }
  const base = matrixPreset(preset);
  const x = cleanAxis(xIn, base.x);
  const y = cleanAxis(yIn, base.y);
  if (!x.name || !y.name) throw new Error("axis names can't be empty");
  const qi = input.quadrants ?? {};
  const q = "tl" in qi || "tr" in qi || "bl" in qi || "br" in qi
    ? { topLeft: (qi as Partial<MatrixQuadrants>).tl, topRight: (qi as Partial<MatrixQuadrants>).tr, bottomLeft: (qi as Partial<MatrixQuadrants>).bl, bottomRight: (qi as Partial<MatrixQuadrants>).br }
    : (qi as { topLeft?: string; topRight?: string; bottomLeft?: string; bottomRight?: string });
  const qc = (v: string | undefined, d: string) => (v === undefined ? d : cleanText(v, MATRIX_MAX_QUADRANT));
  const quadrants: MatrixQuadrants = {
    tl: qc(q.topLeft, base.quadrants.tl),
    tr: qc(q.topRight, base.quadrants.tr),
    bl: qc(q.bottomLeft, base.quadrants.bl),
    br: qc(q.bottomRight, base.quadrants.br),
  };
  const used = new Set<string>();
  const items: MatrixItem[] = [];
  for (const it of input.items) {
    const o = typeof it === "string" ? { text: it } : it;
    const text = cleanText(o.text, MATRIX_MAX_ITEM_TEXT);
    if (!text) continue;
    let id = "id" in o && o.id && MATRIX_ITEM_ID.test(o.id) && !used.has(o.id) ? o.id : "";
    while (!id || used.has(id)) id = newItemId();
    used.add(id);
    items.push({ id, text, color: ("color" in o && o.color) || MATRIX_ITEM_COLORS[items.length % MATRIX_ITEM_COLORS.length]! });
  }
  if (items.length < MATRIX_MIN_ITEMS || items.length > MATRIX_MAX_ITEMS) throw new Error(`a matrix needs ${MATRIX_MIN_ITEMS} to ${MATRIX_MAX_ITEMS} items`);
  const title = cleanText(input.title, MAX_ACTIVITY_TITLE);
  if (!title) throw new Error("add a question");
  const draft = { preset, x, y, quadrants };
  return MatrixDef.parse({
    kind: "matrix",
    title,
    ...draft,
    preset: matchesPreset(draft) ? preset : "custom",
    items,
    showSpread: input.showSpread ?? true,
    requireAll: input.requireAll ?? false,
    anonymous: input.anonymous ?? true,
    hideResults: input.hideResults ?? false,
    presenterCanAnswer: input.presenterCanAnswer ?? false,
  });
}

/** `x >= 50` is right, `y >= 50` is top. */
export function matrixQuadrant(x: number, y: number): Quadrant {
  return y >= MATRIX_MID ? (x >= MATRIX_MID ? "tr" : "tl") : x >= MATRIX_MID ? "br" : "bl";
}

// ---------------------------------------------------------------------------
// Response and results
// ---------------------------------------------------------------------------

export const MatrixResponse = z.object({
  /** [itemId, x, y]. An array, not a record: no object keys from participants. */
  places: z.array(z.tuple([ItemId, pos, pos])).min(1).max(MATRIX_MAX_ITEMS),
});
export type MatrixResponse = z.infer<typeof MatrixResponse>;
export type MatrixPlace = MatrixResponse["places"][number];

const avg = z.number().min(0).max(MATRIX_SCALE);
const whoIndex = z.number().int().min(0).max(MATRIX_MAX_SPREAD - 1);
export const MatrixDot = z.union([z.tuple([pos, pos]), z.tuple([pos, pos, whoIndex])]);
export type MatrixDot = z.infer<typeof MatrixDot>;
export const MatrixItemResult = z.object({
  id: ItemId,
  /** People who placed this item. */
  n: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** Mean position (1 decimal); null when n = 0. */
  x: avg.nullable(),
  y: avg.nullable(),
  /** Population standard deviation per axis, 1 decimal; 0 when n < 2. */
  sx: z.number().min(0).max(MATRIX_SCALE / 2),
  sy: z.number().min(0).max(MATRIX_SCALE / 2),
  /** Individual placements [x, y] or, in named activities, [x, y, whoIndex]. Only when def.showSpread. */
  dots: z.array(MatrixDot).max(MATRIX_MAX_SPREAD).optional(),
});
export type MatrixItemResult = z.infer<typeof MatrixItemResult>;
export const MatrixResults = z
  .object({
    kind: z.literal("matrix"),
    /** People with at least one valid placement on a current item. */
    respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
    items: z.array(MatrixItemResult).max(MATRIX_MAX_ITEMS),
    /** Names for whoIndex. Only when def.showSpread and not def.anonymous. */
    who: z.array(z.string().min(1).max(MATRIX_MAX_WHO_NAME)).max(MATRIX_MAX_SPREAD).optional(),
  })
  .refine(
    (r) => r.items.every((it) => (it.dots ?? []).every((d) => (d.length === 3 ? !!r.who && d[2] < r.who.length : true))),
    "dot names out of range",
  );
export type MatrixResults = z.infer<typeof MatrixResults>;

/** Def-aware check: every item at most once, and at least one place on a current item. */
export function matrixCheck(def: MatrixDef, data: MatrixResponse): true | string {
  const ids = new Set(def.items.map((i) => i.id));
  const seen = new Set<string>();
  let current = 0;
  for (const [id] of data.places) {
    if (seen.has(id)) return "each item can be placed once";
    seen.add(id);
    if (ids.has(id)) current++;
  }
  return current > 0 ? true : "none of these items are in this activity";
}

/** New answers only: with requireAll, every current item must be placed (the phone enforces it too). */
export function matrixCheckSubmit(def: MatrixDef, data: MatrixResponse): true | string {
  if (!def.requireAll) return true;
  const placed = new Set(data.places.map(([id]) => id));
  return def.items.every((it) => placed.has(it.id)) ? true : "place every item";
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Pure and deterministic: the same def and response set in any order give a deep-equal result. */
export function matrixAggregate(def: MatrixDef, responses: ResponseEntry<MatrixResponse>[]): MatrixResults {
  const index = new Map(def.items.map((it, i) => [it.id, i]));
  const acc = def.items.map(() => ({ n: 0, sumX: 0, sumY: 0, sqX: 0, sqY: 0, dots: [] as MatrixDot[] }));
  const rows = [...responses].sort((a, b) => byCodeUnit(a.key, b.key));
  const named = def.showSpread && !def.anonymous;
  const who: string[] = [];
  let respondents = 0;
  for (const { env } of rows) {
    const parsed = MatrixResponse.safeParse(env?.data);
    if (!parsed.success) continue;
    const seen = new Set<number>();
    const mine: Array<[number, number, number]> = [];
    for (const [id, x, y] of parsed.data.places) {
      const i = index.get(id);
      if (i === undefined || seen.has(i)) continue;
      seen.add(i);
      mine.push([i, x, y]);
    }
    if (mine.length === 0) continue;
    if (respondents >= MAX_RESPONDENTS) break;
    respondents++;
    const inSample = respondents <= MATRIX_MAX_SPREAD;
    let w = -1;
    if (named && inSample) {
      who.push(cleanText(env.name, Math.min(MATRIX_MAX_WHO_NAME, MAX_PARTICIPANT_NAME)) || "Guest");
      w = who.length - 1;
    }
    for (const [i, x, y] of mine) {
      const a = acc[i]!;
      a.n++;
      a.sumX += x;
      a.sumY += y;
      a.sqX += x * x;
      a.sqY += y * y;
      if (def.showSpread && inSample) a.dots.push(named ? [x, y, w] : [x, y]);
    }
  }
  const items = def.items.map((it, i): MatrixItemResult => {
    const a = acc[i]!;
    if (a.n === 0) return { id: it.id, n: 0, x: null, y: null, sx: 0, sy: 0, ...(def.showSpread ? { dots: [] } : {}) };
    const mx = a.sumX / a.n;
    const my = a.sumY / a.n;
    const out: MatrixItemResult = {
      id: it.id,
      n: a.n,
      x: r1(mx),
      y: r1(my),
      sx: r1(Math.sqrt(Math.max(0, a.sqX / a.n - mx * mx))),
      sy: r1(Math.sqrt(Math.max(0, a.sqY / a.n - my * my))),
    };
    if (def.showSpread) out.dots = named ? a.dots : a.dots.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    return out;
  });
  return { kind: "matrix", respondents, items, ...(named ? { who } : {}) };
}

// ---------------------------------------------------------------------------
// Text, CSV, export
// ---------------------------------------------------------------------------

/** Results per def item, in def order (items missing from the snapshot read as n = 0). */
export function matrixRows(def: MatrixDef, results: MatrixResults | null): Array<{ item: MatrixItem; index: number; r: MatrixItemResult | null }> {
  const byId = new Map((results?.items ?? []).map((r) => [r.id, r]));
  return def.items.map((item, index) => {
    const r = byId.get(item.id);
    return { item, index, r: r && r.n > 0 && r.x !== null && r.y !== null ? r : null };
  });
}

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();
const answers = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);

export function matrixExportRows(def: MatrixDef, results: MatrixResults): ExportRow[] {
  return matrixRows(def, results).map(({ item, r }) => {
    if (!r) return { text: `${item.text}: no answers`, color: item.color };
    const q = def.quadrants[matrixQuadrant(r.x!, r.y!)];
    const nums = `${def.x.name} ${fmt(r.x!)}, ${def.y.name} ${fmt(r.y!)}, ${answers(r.n)}`;
    return { text: q ? `${item.text}: ${q} (${nums})` : `${item.text} (${nums})`, color: item.color };
  });
}

/** CSV rows, header first. Formula-looking cells are neutralized by the CSV writer. */
export function matrixCsvRows(def: MatrixDef, results: MatrixResults): string[][] {
  const rows: string[][] = [["item", "answers", def.x.name, def.y.name, `${def.x.name} spread`, `${def.y.name} spread`, "quadrant"]];
  for (const { item, r } of matrixRows(def, results)) {
    if (!r) {
      rows.push([item.text, "0", "", "", "", "", ""]);
      continue;
    }
    const quad = matrixQuadrant(r.x!, r.y!);
    rows.push([item.text, String(r.n), fmt(r.x!), fmt(r.y!), fmt(r.sx), fmt(r.sy), def.quadrants[quad] || QUADRANT_NAMES[quad]]);
  }
  return rows;
}

export const QUADRANT_NAMES: Record<Quadrant, string> = {
  tl: "top left",
  tr: "top right",
  bl: "bottom left",
  br: "bottom right",
};

/** Screen reader description of a card. */
export function matrixSummary(def: MatrixDef, results: MatrixResults | null, hidden = false): string {
  const n = results?.respondents ?? 0;
  const head = `2x2 matrix: ${def.title}`;
  if (hidden) return `${head}. Results hidden. ${answers(n)}.`;
  if (!results || n === 0) return `${head}. No answers yet.`;
  const parts = matrixRows(def, results).map(({ item, index, r }) => {
    if (!r) return `${index + 1}, ${item.text}: no answers`;
    const q = def.quadrants[matrixQuadrant(r.x!, r.y!)];
    return `${index + 1}, ${item.text}: ${def.x.name} ${fmt(r.x!)} of 100, ${def.y.name} ${fmt(r.y!)} of 100${q ? `, ${q}` : ""}`;
  });
  return `${head}. ${answers(n)}. ${parts.join(". ")}.`;
}

// Export layout (page px relative to the frame's top left).
const EX_PLOT_X = 140;
const EX_PLOT_Y = 100;
const EX_SIDE = 960;
const EX_STICKY = 140;
const EX_LABEL_H = 32;

/** Positioned export: a 2x2 frame with axes, labels and one sticky per item at its average. */
export function matrixExportPlan(def: MatrixDef, results: MatrixResults | null): ExportPlan {
  const shapes: ExportPlan["shapes"] = [];
  const grey: ColorName = "grey";
  const line = (x: number, y: number, dx: number, dy: number, dash: "solid" | "dashed", head: boolean) =>
    shapes.push({ type: "arrow", x, y, props: { start: { x: 0, y: 0 }, end: { x: dx, y: dy }, dash, color: grey, arrowheadEnd: head ? "arrow" : "none" } });
  const text = (t: string, x: number, y: number, w: number, align: "start" | "middle" | "end") => {
    if (t) shapes.push({ type: "text", x, y, props: { w, text: t, color: grey, size: "s", align } });
  };
  const bottom = EX_PLOT_Y + EX_SIDE;
  const right = EX_PLOT_X + EX_SIDE;
  line(EX_PLOT_X + EX_SIDE / 2, EX_PLOT_Y, 0, EX_SIDE, "dashed", false);
  line(EX_PLOT_X, EX_PLOT_Y + EX_SIDE / 2, EX_SIDE, 0, "dashed", false);
  line(EX_PLOT_X, bottom, EX_SIDE, 0, "solid", true);
  line(EX_PLOT_X, bottom, 0, -EX_SIDE, "solid", true);
  // Axis names and end labels.
  text(def.x.name, EX_PLOT_X + EX_SIDE / 2 - 200, bottom + 8, 400, "middle");
  text(def.x.low, EX_PLOT_X, bottom + 8, 200, "start");
  text(def.x.high, right - 200, bottom + 8, 200, "end");
  text(def.y.name, 8, EX_PLOT_Y + EX_SIDE / 2 - EX_LABEL_H / 2, EX_PLOT_X - 20, "end");
  text(def.y.high, 8, EX_PLOT_Y, EX_PLOT_X - 20, "end");
  text(def.y.low, 8, bottom - EX_LABEL_H, EX_PLOT_X - 20, "end");
  // Quadrant labels, 16 px inside the plot corners.
  const qw = EX_SIDE / 2 - 32;
  text(def.quadrants.tl, EX_PLOT_X + 16, EX_PLOT_Y + 16, qw, "start");
  text(def.quadrants.tr, right - 16 - qw, EX_PLOT_Y + 16, qw, "end");
  text(def.quadrants.bl, EX_PLOT_X + 16, bottom - 16 - EX_LABEL_H, qw, "start");
  text(def.quadrants.br, right - 16 - qw, bottom - 16 - EX_LABEL_H, qw, "end");

  const rows = matrixRows(def, results);
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const placed: Array<{ x: number; y: number }> = [];
  const unplaced: MatrixItem[] = [];
  for (const { item, r } of rows) {
    if (!r) {
      unplaced.push(item);
      continue;
    }
    let cx = EX_PLOT_X + (r.x! / MATRIX_SCALE) * EX_SIDE;
    let cy = EX_PLOT_Y + (1 - r.y! / MATRIX_SCALE) * EX_SIDE;
    for (let shifts = 0; shifts < 9 && placed.some((p) => Math.hypot(p.x - cx, p.y - cy) < 24); shifts++) {
      cx += 28;
      cy += 28;
    }
    placed.push({ x: cx, y: cy });
    const sx = clamp(cx - EX_STICKY / 2, EX_PLOT_X, right - EX_STICKY);
    const sy = clamp(cy - EX_STICKY / 2, EX_PLOT_Y, bottom - EX_STICKY);
    shapes.push({ type: "sticky", x: Math.round(sx), y: Math.round(sy), props: { w: EX_STICKY, h: EX_STICKY, text: item.text, color: item.color, size: "s" } });
  }
  let h = 1200;
  if (unplaced.length) {
    text("Not placed", EX_PLOT_X, 1110, 400, "start");
    unplaced.forEach((item, i) => {
      shapes.push({
        type: "sticky",
        x: EX_PLOT_X + (i % 6) * (EX_STICKY + 12),
        y: 1150 + Math.floor(i / 6) * (EX_STICKY + 12),
        props: { w: EX_STICKY, h: EX_STICKY, text: item.text, color: item.color, size: "s" },
      });
    });
    h = unplaced.length > 6 ? 1560 : 1400;
  }
  return { frame: { w: 1200, h, name: cleanText(def.title, 200) }, shapes: shapes.slice(0, MATRIX_EXPORT_MAX_RECORDS - 1) };
}

// ---------------------------------------------------------------------------
// Registry entry
// ---------------------------------------------------------------------------

const exampleItems: MatrixItem[] = [
  { id: "dark01", text: "Dark mode", color: "blue" },
  { id: "offl01", text: "Offline export", color: "orange" },
  { id: "tmpl01", text: "Templates", color: "green" },
];

export const matrixKind: ActivityKind<MatrixDef, MatrixResponse, MatrixResults> = {
  kind: "matrix",
  label: "2x2 matrix",
  def: MatrixDef,
  response: MatrixResponse,
  results: MatrixResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "hideResults", "presenterCanAnswer", "preset", "x", "y", "quadrants", "items", "showSpread", "requireAll"],
  defaults: matrixDefaults,
  aggregate: (def, rs) => matrixAggregate(def, rs),
  exportRows: matrixExportRows,
  exportPlan: matrixExportPlan,
  csvRows: matrixCsvRows,
  input: MatrixInput,
  fromInput: (input: MatrixInput) => {
    try {
      return matrixDefFrom(input);
    } catch (e) {
      // Reported to MCP callers as invalid input.
      throw new z.ZodError([{ code: "custom", path: ["def"], message: e instanceof Error ? e.message : String(e), input }]);
    }
  },
  check: matrixCheck,
  checkSubmit: matrixCheckSubmit,
  size: { w: MATRIX_CARD_W, h: MATRIX_CARD_H },
  examples: {
    def: {
      kind: "matrix",
      title: "Which ideas first?",
      anonymous: true,
      hideResults: false,
      presenterCanAnswer: false,
      preset: "prioritization",
      ...matrixPreset("prioritization"),
      items: exampleItems,
      showSpread: true,
      requireAll: false,
    },
    responses: [
      { places: [["dark01", 20, 90], ["offl01", 80, 70], ["tmpl01", 30, 40]] },
      { places: [["dark01", 30, 80], ["tmpl01", 60, 20]] },
      { places: [["offl01", 70, 60]] },
    ],
  },
};
