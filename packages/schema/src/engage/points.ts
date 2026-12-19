/**
 * "100 points" (budget allocation), kind `points` (plan 10). Each participant splits a fixed
 * budget over 2 to 10 items; results are the average points per item. Pure; no yjs.
 */
import { z } from "zod";
import { Color, type ColorName } from "../colors";
import { randomId } from "../ids";
import { cleanText } from "../text";
import { MAX_ACTIVITY_TITLE, MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, ExportRow, ResponseEntry } from "./registry";
import { CommonDef } from "./types";

export const MIN_POINTS_ITEMS = 2;
export const MAX_POINTS_ITEMS = 10;
export const MAX_POINTS_ITEM_TEXT = 80;
export const MIN_POINTS_TOTAL = 10;
export const MAX_POINTS_TOTAL = 1000;
export const DEFAULT_POINTS_TOTAL = 100;
export const POINTS_STEPS = [1, 5, 10, 25, 50, 100] as const;
export type PointsStep = (typeof POINTS_STEPS)[number];
export const DEFAULT_POINTS_STEP: PointsStep = 10;
/** Default item colours, by item position. */
export const POINTS_ITEM_COLORS = [
  "blue", "green", "orange", "violet", "pink", "light-blue", "yellow", "red", "light-green", "grey",
] as const satisfies readonly ColorName[];

export const POINTS_ITEM_ID = /^[A-Za-z0-9_-]{1,16}$/;
const ItemId = z.string().regex(POINTS_ITEM_ID);
const pointsValue = z.number().int().min(0).max(MAX_POINTS_TOTAL);
const StepSchema = z.union(POINTS_STEPS.map((s) => z.literal(s)) as unknown as [z.ZodLiteral<PointsStep>, ...z.ZodLiteral<PointsStep>[]]);

export const PointsItem = z.object({
  id: ItemId,
  text: z.string().min(1).max(MAX_POINTS_ITEM_TEXT),
  /** Missing: POINTS_ITEM_COLORS[index]. */
  color: Color.optional(),
});
export type PointsItem = z.infer<typeof PointsItem>;

export const PointsDef = CommonDef.extend({
  kind: z.literal("points"),
  items: z.array(PointsItem).min(MIN_POINTS_ITEMS).max(MAX_POINTS_ITEMS),
  total: z.number().int().min(MIN_POINTS_TOTAL).max(MAX_POINTS_TOTAL).default(DEFAULT_POINTS_TOTAL),
  step: StepSchema.default(DEFAULT_POINTS_STEP),
  mustSpendAll: z.boolean().default(false),
})
  .refine((d) => new Set(d.items.map((i) => i.id)).size === d.items.length, "duplicate item id")
  .refine((d) => d.step <= d.total, "step larger than total");
export type PointsDef = z.infer<typeof PointsDef>;

/** One participant's split: item id -> points. Zero entries may be left out. */
export const PointsResponse = z.object({
  points: z.record(ItemId, pointsValue).refine((o) => Object.keys(o).length <= MAX_POINTS_ITEMS, "too many items"),
});
export type PointsResponse = z.infer<typeof PointsResponse>;

export const PointsResults = z.object({
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** def.total when aggregated. */
  total: z.number().int().min(MIN_POINTS_TOTAL).max(MAX_POINTS_TOTAL),
  /** Def order (stable). Viewers sort with rankPoints. */
  items: z
    .array(
      z.object({
        id: ItemId,
        sum: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_POINTS_TOTAL),
        /** sum / respondents, 1 decimal. */
        avg: z.number().min(0).max(MAX_POINTS_TOTAL),
        /** Respondents who gave this item more than 0. */
        givers: z.number().int().min(0).max(MAX_RESPONDENTS),
      }),
    )
    .max(MAX_POINTS_ITEMS),
  /** Average points left unspent, 1 decimal. */
  unspentAvg: z.number().min(0).max(MAX_POINTS_TOTAL),
});
export type PointsResults = z.infer<typeof PointsResults>;

/** Item colour: its own, else by position. */
export const pointsItemColor = (def: Pick<PointsDef, "items">, i: number): ColorName =>
  def.items[i]?.color ?? POINTS_ITEM_COLORS[i % POINTS_ITEM_COLORS.length]!;

/** Largest allowed step that is <= total. */
export function clampStep(step: number, total: number): PointsStep {
  let best: PointsStep = POINTS_STEPS[0];
  for (const s of POINTS_STEPS) if (s <= total && s <= step) best = s;
  return best;
}

export type PointsCheck =
  | { ok: true; points: Record<string, number>; spent: number }
  | { ok: false; reason: "empty" | "over" | "incomplete" | "unknown"; spent: number; unknown?: string };

/**
 * Def-aware check used by the join page and new answers (`checkSubmit`, MCP), and leniently by
 * the response reader (`check`, `aggregatePoints`). Zero entries are dropped. An id that is not an
 * item of the def refuses the whole answer, unless `lenient`: then it is ignored, so answers given
 * before an item was removed still count for the other items.
 */
export function checkPointsResponse(
  def: Pick<PointsDef, "items" | "total" | "mustSpendAll">,
  data: PointsResponse,
  opts?: { lenient?: boolean },
): PointsCheck {
  const known = new Set(def.items.map((i) => i.id));
  const out: Record<string, number> = {};
  let spent = 0;
  for (const [id, n] of Object.entries(data.points)) {
    if (!known.has(id)) {
      if (opts?.lenient) continue;
      return { ok: false, reason: "unknown", spent, unknown: id };
    }
    if (n === 0) continue;
    out[id] = n;
    spent += n;
  }
  if (spent === 0) return { ok: false, reason: "empty", spent };
  if (spent > def.total) return { ok: false, reason: "over", spent };
  if (def.mustSpendAll && spent !== def.total) return { ok: false, reason: "incomplete", spent };
  return { ok: true, points: out, spent };
}

/** The error text for a failed check (MCP `invalid_input` message). */
export function pointsCheckMessage(def: Pick<PointsDef, "items" | "total">, c: Exclude<PointsCheck, { ok: true }>): string {
  switch (c.reason) {
    case "empty":
      return "place at least 1 point";
    case "over":
      return `over the budget of ${def.total} points (got ${c.spent})`;
    case "incomplete":
      return `this activity needs all ${def.total} points placed (got ${c.spent})`;
    case "unknown":
      return `unknown item "${c.unknown}"; items are ${def.items.map((i) => i.id).join(", ")}`;
  }
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Pure and order-independent. Entries are already filtered by the response reader. */
export function aggregatePoints(def: PointsDef, entries: ResponseEntry<PointsResponse>[]): PointsResults {
  // The reader gives one entry per participant, capped and sorted; sort again so the cap below is deterministic.
  const sorted = [...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const valid: Array<{ points: Record<string, number>; spent: number }> = [];
  for (const e of sorted) {
    const c = checkPointsResponse(def, e.env.data, { lenient: true });
    if (c.ok) valid.push(c);
    if (valid.length === MAX_RESPONDENTS) break;
  }
  const n = valid.length;
  const items = def.items.map((it) => {
    let sum = 0;
    let givers = 0;
    for (const v of valid) {
      const p = v.points[it.id] ?? 0;
      sum += p;
      if (p > 0) givers++;
    }
    return { id: it.id, sum, avg: n ? round1(sum / n) : 0, givers };
  });
  const spent = valid.reduce((s, v) => s + v.spent, 0);
  return { respondents: n, total: def.total, items, unspentAvg: n ? round1((n * def.total - spent) / n) : 0 };
}

export interface RankedPointsItem {
  id: string;
  text: string;
  color: ColorName;
  sum: number;
  avg: number;
  givers: number;
  /** 1-based; equal sums share a rank. */
  rank: number;
}

/** Display order for card, join page, MCP and export: sum desc, then def order. */
export function rankPoints(def: Pick<PointsDef, "items">, results: PointsResults | null): RankedPointsItem[] {
  const byId = new Map((results?.items ?? []).map((r) => [r.id, r]));
  const rows = def.items.map((it, i) => {
    const r = byId.get(it.id);
    return { id: it.id, text: it.text, color: pointsItemColor(def, i), sum: r?.sum ?? 0, avg: r?.avg ?? 0, givers: r?.givers ?? 0, rank: 0, i };
  });
  rows.sort((a, b) => b.sum - a.sum || a.i - b.i);
  let rank = 0;
  return rows.map((r, k) => {
    if (k === 0 || r.sum !== rows[k - 1]!.sum) rank = k + 1;
    const { i: _i, ...rest } = r;
    return { ...rest, rank };
  });
}

/** "32.5" or "30". */
export const formatPoints = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Card label: "100 points" or "{total} points". */
export const pointsLabel = (total: number) => `${total} points`;

const dupNames = (texts: string[]) => new Set(texts.map((t) => t.toLowerCase())).size !== texts.length;

/** MCP input: plain item texts; ids are generated. */
export const PointsInput = z
  .object({
    kind: z.literal("points"),
    title: z.string().max(MAX_ACTIVITY_TITLE),
    items: z
      .array(z.union([z.string().max(MAX_POINTS_ITEM_TEXT), // An item may carry its id (a full def read back from the board); ids are generated otherwise.
        z.object({ id: ItemId.optional(), text: z.string().max(MAX_POINTS_ITEM_TEXT), color: Color.optional() })]))
      .min(MIN_POINTS_ITEMS)
      .max(MAX_POINTS_ITEMS),
    total: z.number().int().min(MIN_POINTS_TOTAL).max(MAX_POINTS_TOTAL).optional().describe(`default ${DEFAULT_POINTS_TOTAL}`),
    step: StepSchema.optional().describe(`one of ${POINTS_STEPS.join(", ")}; default ${DEFAULT_POINTS_STEP} (or the largest <= total)`),
    mustSpendAll: z.boolean().optional().describe("participants must place the whole budget (default false)"),
    anonymous: z.boolean().optional(),
    hideResults: z.boolean().optional(),
    presenterCanAnswer: z.boolean().optional(),
  })
  .superRefine((d, ctx) => {
    const texts = d.items.map((i) => cleanText(typeof i === "string" ? i : i.text, MAX_POINTS_ITEM_TEXT)).filter(Boolean);
    if (texts.length < MIN_POINTS_ITEMS) ctx.addIssue({ code: "custom", path: ["items"], message: `needs at least ${MIN_POINTS_ITEMS} non-empty items` });
    if (dupNames(texts)) ctx.addIssue({ code: "custom", path: ["items"], message: "items must have different names" });
    const total = d.total ?? DEFAULT_POINTS_TOTAL;
    if (d.step !== undefined && d.step > total) ctx.addIssue({ code: "custom", path: ["step"], message: `step must be at most the total (${total})` });
    if (!cleanText(d.title, MAX_ACTIVITY_TITLE)) ctx.addIssue({ code: "custom", path: ["title"], message: "title is required" });
  });
export type PointsInput = z.infer<typeof PointsInput>;

/** A new item id. */
export const newPointsItemId = () => randomId(8);

export function pointsFromInput(input: PointsInput): PointsDef {
  const items: PointsItem[] = [];
  const used = new Set<string>();
  for (const it of input.items) {
    const text = cleanText(typeof it === "string" ? it : it.text, MAX_POINTS_ITEM_TEXT);
    if (!text) continue;
    const color = typeof it === "string" ? undefined : it.color;
    const given = typeof it === "string" ? undefined : it.id;
    let id = given && !used.has(given) ? given : newPointsItemId();
    while (used.has(id)) id = newPointsItemId();
    used.add(id);
    items.push(color ? { id, text, color } : { id, text });
  }
  const total = input.total ?? DEFAULT_POINTS_TOTAL;
  return {
    kind: "points",
    title: cleanText(input.title, MAX_ACTIVITY_TITLE),
    anonymous: input.anonymous ?? true,
    hideResults: input.hideResults ?? false,
    presenterCanAnswer: input.presenterCanAnswer ?? false,
    items,
    total,
    step: input.step ?? clampStep(DEFAULT_POINTS_STEP, total),
    mustSpendAll: input.mustSpendAll ?? false,
  };
}

export function pointsExportRows(def: PointsDef, results: PointsResults): ExportRow[] {
  const title = cleanText(def.title, MAX_ACTIVITY_TITLE);
  const rows: ExportRow[] = [
    { text: `${title}: ${results.respondents} ${results.respondents === 1 ? "response" : "responses"}, ${def.total} points each`, color: "grey" },
  ];
  for (const r of rankPoints(def, results)) {
    const text = cleanText(r.text, MAX_POINTS_ITEM_TEXT);
    rows.push({
      text: `${r.rank}. ${text}: ${formatPoints(r.avg)} avg (${r.sum} points, ${r.givers} ${r.givers === 1 ? "person" : "people"})`,
      color: r.color,
      value: r.avg,
    });
  }
  return rows;
}

export const pointsKind: ActivityKind<PointsDef, PointsResponse, PointsResults> = {
  kind: "points",
  label: "100 points",
  cardLabel: (def) => pointsLabel(def.total),
  def: PointsDef,
  response: PointsResponse,
  results: PointsResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "anonymous", "hideResults", "presenterCanAnswer"],
  // Item text, colour and order may change while answered; the set of item ids may not (#115).
  liveChange: (f, a, b) =>
    f === "items" ? a.items.map((i) => i.id).sort().join("|") === b.items.map((i) => i.id).sort().join("|") : undefined,
  defaults: () =>
    PointsDef.parse({
      kind: "points",
      title: "Where should we spend our effort?",
      items: ["Option 1", "Option 2", "Option 3"].map((text) => ({ id: newPointsItemId(), text })),
    }),
  aggregate: (def, entries) => aggregatePoints(def, entries),
  exportRows: pointsExportRows,
  csvRows: (def, results) => [
    ["rank", "item", "average", "points", "people"],
    ...rankPoints(def, results).map((r) => [String(r.rank), cleanText(r.text, MAX_POINTS_ITEM_TEXT), formatPoints(r.avg), String(r.sum), String(r.givers)]),
  ],
  input: PointsInput,
  fromInput: (input: PointsInput) => pointsFromInput(input),
  // Reading ignores unknown item ids (an item removed while open); new answers must use known ids.
  check: (def, data) => {
    if (checkPointsResponse(def, data, { lenient: true }).ok) return true;
    // Refused either way: the strict message names an unknown item first (MCP error text).
    const c = checkPointsResponse(def, data);
    return c.ok ? true : pointsCheckMessage(def, c);
  },
  checkSubmit: (def, data) => {
    const c = checkPointsResponse(def, data);
    return c.ok ? true : pointsCheckMessage(def, c);
  },
  examples: {
    def: {
      kind: "points",
      title: "Where should we spend Q3?",
      anonymous: true,
      hideResults: false,
      presenterCanAnswer: false,
      items: [
        { id: "speed", text: "Speed" },
        { id: "onboard", text: "Onboarding" },
        { id: "mobile", text: "Mobile" },
      ],
      total: 100,
      step: 10,
      mustSpendAll: false,
    },
    responses: [{ points: { speed: 60, onboard: 40 } }, { points: { mobile: 100 } }, { points: { speed: 20, onboard: 30, mobile: 30 } }],
  },
};
