/**
 * Scales (kind "scale", plan 05): rate up to 6 statements on one shared scale of 2 to 10
 * steps (numbers, stars or faces). Results: per statement counts, n, average and median.
 * Pure; no yjs.
 */
import { z } from "zod";
import type { ColorName } from "../colors";
import { randomId } from "../ids";
import { cleanText } from "../text";
import { MAX_ACTIVITY_TITLE, MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, ExportRow, ResponseEntry } from "./registry";
import { CommonDef } from "./types";

export const MAX_SCALE_STATEMENTS = 6;
export const MAX_SCALE_STATEMENT_TEXT = 120;
export const MAX_SCALE_TITLE = MAX_ACTIVITY_TITLE;
export const MAX_SCALE_LABEL = 40;
export const MIN_SCALE_STEPS = 2;
export const MAX_SCALE_STEPS = 10;
export const DEFAULT_SCALE_STEPS = 5;
export const MAX_SCALE_FACE_STEPS = 5;
/** Card height that fits `n` statements (plan 05, 3.1: 104 + 72 per statement + 48). */
export const scaleCardHeight = (n: number) => 104 + 72 * Math.max(1, n) + 48;
export const SCALE_STYLES = ["numbers", "stars", "faces"] as const;
export type ScaleStyle = (typeof SCALE_STYLES)[number];
/** Statement colors by position (board color names, so themes restyle them). */
export const SCALE_COLORS = ["blue", "green", "orange", "violet", "red", "light-blue"] as const satisfies readonly ColorName[];

export const SCALE_PRESETS = {
  agree: { steps: 5, style: "numbers", minLabel: "Strongly disagree", maxLabel: "Strongly agree" },
  ten: { steps: 10, style: "numbers", minLabel: "Low", maxLabel: "High" },
  faces: { steps: 5, style: "faces", minLabel: "", maxLabel: "" },
  stars: { steps: 5, style: "stars", minLabel: "", maxLabel: "" },
} as const satisfies Record<string, { steps: number; style: ScaleStyle; minLabel: string; maxLabel: string }>;
export type ScalePresetId = keyof typeof SCALE_PRESETS;
export const SCALE_PRESET_IDS = Object.keys(SCALE_PRESETS) as ScalePresetId[];
export const SCALE_PRESET_NAMES: Record<ScalePresetId, string> = {
  agree: "Agree / disagree",
  ten: "1 to 10",
  faces: "Faces",
  stars: "Stars",
};

/** Fixed face glyphs per step count, with screen-reader names. Participants never supply glyphs. */
export const SCALE_FACES: Record<2 | 3 | 4 | 5, ReadonlyArray<{ emoji: string; name: string }>> = {
  2: [{ emoji: "🙁", name: "Unhappy" }, { emoji: "🙂", name: "Happy" }],
  3: [{ emoji: "🙁", name: "Unhappy" }, { emoji: "😐", name: "Neutral" }, { emoji: "🙂", name: "Happy" }],
  4: [
    { emoji: "😞", name: "Very unhappy" }, { emoji: "🙁", name: "Unhappy" },
    { emoji: "🙂", name: "Happy" }, { emoji: "😄", name: "Very happy" },
  ],
  5: [
    { emoji: "😞", name: "Very unhappy" }, { emoji: "🙁", name: "Unhappy" }, { emoji: "😐", name: "Neutral" },
    { emoji: "🙂", name: "Happy" }, { emoji: "😄", name: "Very happy" },
  ],
};

/** Face for value v (1-based) on a scale of `steps`, or null outside 2..5 steps. */
export function scaleFace(steps: number, v: number): { emoji: string; name: string } | null {
  const row = SCALE_FACES[steps as 2 | 3 | 4 | 5];
  return row?.[v - 1] ?? null;
}

const STATEMENT_ID = /^[A-Za-z0-9]{1,16}$/;
const StatementId = z.string().regex(STATEMENT_ID);
const label = z.string().max(MAX_SCALE_LABEL);

export const ScaleStatement = z.object({
  id: StatementId,
  text: z.string().max(MAX_SCALE_STATEMENT_TEXT),
});
export type ScaleStatement = z.infer<typeof ScaleStatement>;

export const ScaleDef = CommonDef.extend({
  kind: z.literal("scale"),
  statements: z.array(ScaleStatement).min(1).max(MAX_SCALE_STATEMENTS),
  steps: z.number().int().min(MIN_SCALE_STEPS).max(MAX_SCALE_STEPS),
  style: z.enum(SCALE_STYLES),
  minLabel: label,
  maxLabel: label,
}).superRefine((d, ctx) => {
  const ids = new Set(d.statements.map((s) => s.id));
  if (ids.size !== d.statements.length) ctx.addIssue({ code: "custom", path: ["statements"], message: "statement ids must be unique" });
  if (d.style === "faces" && d.steps > MAX_SCALE_FACE_STEPS) {
    ctx.addIssue({ code: "custom", path: ["steps"], message: `faces style needs steps ${MIN_SCALE_STEPS} to ${MAX_SCALE_FACE_STEPS}` });
  }
  if (d.statements.length > 1 && d.statements.some((s) => !s.text.trim())) {
    ctx.addIssue({ code: "custom", path: ["statements"], message: "statement text is required when there is more than one statement" });
  }
});
export type ScaleDef = z.infer<typeof ScaleDef>;

/** One participant's answer: statement id -> value (1..steps). Skipped statements are absent. */
export const ScaleResponse = z.object({
  ratings: z.record(StatementId, z.number().int().min(1).max(MAX_SCALE_STEPS)),
}).refine((r) => {
  const n = Object.keys(r.ratings).length;
  return n >= 1 && n <= MAX_SCALE_STATEMENTS;
}, `rate 1 to ${MAX_SCALE_STATEMENTS} statements`);
export type ScaleResponse = z.infer<typeof ScaleResponse>;

const count = z.number().int().min(0).max(MAX_RESPONDENTS);
export const ScaleStatementResult = z.object({
  id: StatementId,
  /** counts[v - 1] = people who chose v. */
  counts: z.array(count).min(MIN_SCALE_STEPS).max(MAX_SCALE_STEPS),
  n: count,
  /** Respondents who skipped this statement. */
  skipped: count,
  /** 2 decimals; null when n = 0. */
  avg: z.number().min(1).max(MAX_SCALE_STEPS).nullable(),
  /** x or x.5; null when n = 0. */
  median: z.number().min(1).max(MAX_SCALE_STEPS).nullable(),
});
export type ScaleStatementResult = z.infer<typeof ScaleStatementResult>;

export const ScaleResults = z.object({
  kind: z.literal("scale"),
  /** People with at least one valid rating. */
  respondents: count,
  statements: z.array(ScaleStatementResult).max(MAX_SCALE_STATEMENTS),
});
export type ScaleResults = z.infer<typeof ScaleResults>;

// ---------------- helpers ----------------

export const newStatementId = () => randomId(6);

export function scaleDefaults(): ScaleDef {
  return ScaleDef.parse({
    kind: "scale",
    title: "How much do you agree?",
    statements: [
      { id: newStatementId(), text: "Statement 1" },
      { id: newStatementId(), text: "Statement 2" },
    ],
    ...SCALE_PRESETS.agree,
  });
}

/** Which preset the def's steps, style and labels match, or "custom". */
export function presetOf(def: Pick<ScaleDef, "steps" | "style" | "minLabel" | "maxLabel">): ScalePresetId | "custom" {
  for (const id of SCALE_PRESET_IDS) {
    const p = SCALE_PRESETS[id];
    if (p.steps === def.steps && p.style === def.style && p.minLabel === def.minLabel && p.maxLabel === def.maxLabel) return id;
  }
  return "custom";
}

export function applyPreset<D extends ScaleDef>(def: D, id: ScalePresetId): D {
  return { ...def, ...SCALE_PRESETS[id] };
}

/** True when existing answers would no longer fit: steps changed, or the set of statement ids changed. */
export function scaleStructureChanged(a: ScaleDef, b: ScaleDef): boolean {
  if (a.steps !== b.steps) return true;
  const ia = a.statements.map((s) => s.id).sort();
  const ib = b.statements.map((s) => s.id).sort();
  return ia.length !== ib.length || ia.some((id, i) => id !== ib[i]);
}

/**
 * Def-aware response: keeps ratings whose statement exists and whose value fits 1..steps.
 * Null when the data is malformed or nothing valid is left.
 */
export function normalizeScaleResponse(def: ScaleDef, data: unknown): ScaleResponse | null {
  const r = ScaleResponse.safeParse(data);
  if (!r.success) return null;
  const ratings: Record<string, number> = {};
  let n = 0;
  for (const s of def.statements) {
    if (!Object.hasOwn(r.data.ratings, s.id)) continue;
    const v = r.data.ratings[s.id]!;
    if (v >= 1 && v <= def.steps) {
      ratings[s.id] = v;
      n++;
    }
  }
  return n ? { ratings } : null;
}

/** New answers only: every rating is for a current statement and fits 1..steps. */
export function checkScaleSubmit(def: ScaleDef, data: ScaleResponse): true | string {
  const ids = new Set(def.statements.map((s) => s.id));
  for (const [id, v] of Object.entries(data.ratings)) {
    if (!ids.has(id)) return "that statement is not in this activity";
    if (v < 1 || v > def.steps) return `ratings go from 1 to ${def.steps}`;
  }
  return true;
}

/** Positional ratings (MCP, demos): values[i] rates statement i; null or a missing tail = skip. Throws on bad input. */
export function scaleFromList(def: ScaleDef, values: ReadonlyArray<number | null>): ScaleResponse {
  if (values.length > def.statements.length) {
    throw new Error(`ratings has more entries than statements (${def.statements.length})`);
  }
  const ratings: Record<string, number> = {};
  values.forEach((v, i) => {
    if (v === null) return;
    if (!Number.isInteger(v) || v < 1 || v > def.steps) throw new Error(`rating must be 1 to ${def.steps}`);
    ratings[def.statements[i]!.id] = v;
  });
  if (!Object.keys(ratings).length) throw new Error("rate at least one statement");
  return { ratings };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Median of a value histogram (counts[v - 1]): x or x.5. Null when empty. */
export function medianOf(counts: readonly number[]): number | null {
  const n = counts.reduce((a, b) => a + b, 0);
  if (!n) return null;
  const lo = Math.floor((n + 1) / 2);
  const hi = Math.ceil((n + 1) / 2);
  const at = (pos: number) => {
    let cum = 0;
    for (let i = 0; i < counts.length; i++) {
      cum += counts[i]!;
      if (cum >= pos) return i + 1;
    }
    return counts.length;
  };
  return (at(lo) + at(hi)) / 2;
}

export function aggregateScale(def: ScaleDef, responses: ReadonlyArray<ResponseEntry<unknown>>): ScaleResults {
  // Duplicate keys: the last entry wins. Responses with nothing valid left do not count.
  const byKey = new Map<string, ScaleResponse>();
  for (const { key, env } of responses) {
    const r = normalizeScaleResponse(def, env?.data);
    if (r) byKey.set(key, r);
    else byKey.delete(key);
  }
  const keys = [...byKey.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, MAX_RESPONDENTS);
  const index = new Map(def.statements.map((s, i) => [s.id, i]));
  const counts = def.statements.map(() => Array.from({ length: def.steps }, () => 0));
  for (const k of keys) {
    const r = byKey.get(k)!;
    for (const s of def.statements) {
      if (!Object.hasOwn(r.ratings, s.id)) continue;
      counts[index.get(s.id)!]![r.ratings[s.id]! - 1]!++;
    }
  }
  return {
    kind: "scale",
    respondents: keys.length,
    statements: def.statements.map((s, i) => {
      const c = counts[i]!;
      const n = c.reduce((a, b) => a + b, 0);
      const sum = c.reduce((a, b, j) => a + b * (j + 1), 0);
      return { id: s.id, counts: c, n, skipped: keys.length - n, avg: n ? round2(sum / n) : null, median: medianOf(c) };
    }),
  };
}

/** Statement text for display: a sole statement with empty text is a single rating of the title. */
export const statementLabel = (def: ScaleDef, i: number) => def.statements[i]?.text.trim() || def.title;
export const isSingleRating = (def: ScaleDef) => def.statements.length === 1 && !def.statements[0]!.text.trim();

/** Results of a statement by id (results may be for an older def). */
export function statementResult(results: ScaleResults | null, id: string): ScaleStatementResult | null {
  return results?.statements.find((s) => s.id === id) ?? null;
}

export function scaleExportRows(def: ScaleDef, results: ScaleResults): ExportRow[] {
  return def.statements.map((s, i) => {
    const r = statementResult(results, s.id);
    const n = r?.n ?? 0;
    const text = cleanText(`${statementLabel(def, i)}: avg ${r?.avg ?? "-"} of ${def.steps} (${n} ${n === 1 ? "answer" : "answers"})`, 400);
    // No `value`: the text already carries the average (export would append it again).
    return { text, color: SCALE_COLORS[i % SCALE_COLORS.length] };
  });
}

export function scaleCsvRows(def: ScaleDef, results: ScaleResults): string[][] {
  const head = ["statement", "n", "average", "median", "skipped", ...Array.from({ length: def.steps }, (_, i) => `count_${i + 1}`)];
  return [
    head,
    ...def.statements.map((s, i) => {
      const r = statementResult(results, s.id);
      const counts = Array.from({ length: def.steps }, (_, j) => String(r?.counts[j] ?? 0));
      return [statementLabel(def, i), String(r?.n ?? 0), r?.avg === null || !r ? "" : String(r.avg), r?.median === null || !r ? "" : String(r.median), String(r?.skipped ?? results.respondents), ...counts];
    }),
  ];
}

// ---------------- MCP input ----------------

/** Plain MCP input: statement texts and a preset; the server generates statement ids. */
export const ScaleInput = CommonDef.extend({
  kind: z.literal("scale"),
  statements: z.array(z.union([z.string().max(MAX_SCALE_STATEMENT_TEXT), ScaleStatement.partial({ id: true })])).min(1).max(MAX_SCALE_STATEMENTS)
    .describe("1-6 statements to rate (texts). One empty string = single rating of the title."),
  preset: z.enum(SCALE_PRESET_IDS as [ScalePresetId, ...ScalePresetId[]]).optional().describe("Fills steps, style and labels (default agree)"),
  steps: z.number().int().min(MIN_SCALE_STEPS).max(MAX_SCALE_STEPS).optional(),
  style: z.enum(SCALE_STYLES).optional(),
  minLabel: label.optional(),
  maxLabel: label.optional(),
});
export type ScaleInput = z.infer<typeof ScaleInput>;

export function scaleFromInput(input: ScaleInput): ScaleDef {
  // Strings or { id?, text } (a def read back from the board keeps its statement ids).
  const given = input.statements
    .map((t) => (typeof t === "string" ? { text: t } : t))
    .map((t) => ({ id: t.id, text: cleanText(t.text, MAX_SCALE_STATEMENT_TEXT) }))
    .filter((t) => t.text);
  const p = SCALE_PRESETS[input.preset ?? "agree"];
  const ids = new Set<string>();
  const id = (want?: string) => {
    let s = want && !ids.has(want) ? want : newStatementId();
    while (ids.has(s)) s = newStatementId();
    ids.add(s);
    return s;
  };
  return {
    kind: "scale",
    title: input.title,
    anonymous: input.anonymous,
    hideResults: input.hideResults,
    presenterCanAnswer: input.presenterCanAnswer,
    statements: given.length ? given.map((t) => ({ id: id(t.id), text: t.text })) : [{ id: id(input.statements.length === 1 && typeof input.statements[0] === "object" ? input.statements[0].id : undefined), text: "" }],
    steps: input.steps ?? p.steps,
    style: input.style ?? p.style,
    minLabel: cleanText(input.minLabel ?? p.minLabel, MAX_SCALE_LABEL),
    maxLabel: cleanText(input.maxLabel ?? p.maxLabel, MAX_SCALE_LABEL),
  };
}

/** MCP answer: `{ ratings: [4, null] }` by statement position, or `{ ratings: { <statementId>: 4 } }`. */
export function scaleResponseInput(def: ScaleDef, input: unknown): ScaleResponse {
  const ratings = (input as { ratings?: unknown } | null)?.ratings;
  if (Array.isArray(ratings)) {
    if (ratings.some((v) => v !== null && typeof v !== "number")) throw new Error(`rating must be 1 to ${def.steps} or null`);
    return scaleFromList(def, ratings as Array<number | null>);
  }
  const r = ScaleResponse.safeParse(input);
  if (!r.success) throw new Error("ratings must be a list by statement position (null = skip) or an object by statement id");
  for (const [id, v] of Object.entries(r.data.ratings)) {
    if (!def.statements.some((s) => s.id === id)) throw new Error(`unknown statement id ${id}; or send ratings as a list by statement position, e.g. [4, null]`);
    if (v > def.steps) throw new Error(`rating must be 1 to ${def.steps}`);
  }
  return r.data;
}

export const scaleKind: ActivityKind<ScaleDef, ScaleResponse, ScaleResults> = {
  kind: "scale",
  label: "Scales",
  def: ScaleDef,
  response: ScaleResponse,
  results: ScaleResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "anonymous", "hideResults", "presenterCanAnswer", "minLabel", "maxLabel", "statements"],
  // Statement text may change while answered; adding, removing or reordering needs Stop + Reset.
  liveChange: (f, a, b) =>
    f === "statements" ? a.statements.map((s) => s.id).join("|") === b.statements.map((s) => s.id).join("|") : undefined,
  defaults: scaleDefaults,
  aggregate: (def, responses) => aggregateScale(def, responses),
  exportRows: scaleExportRows,
  csvRows: scaleCsvRows,
  input: ScaleInput,
  fromInput: scaleFromInput,
  responseInput: scaleResponseInput,
  check: (def, data) => (normalizeScaleResponse(def, data) ? true : "rate at least one statement"),
  checkSubmit: checkScaleSubmit,
  examples: {
    def: {
      kind: "scale", title: "How was the workshop?", anonymous: true, hideResults: false, presenterCanAnswer: false,
      statements: [{ id: "s1", text: "Pace was right" }, { id: "s2", text: "I learned something" }],
      ...SCALE_PRESETS.agree,
    },
    responses: [{ ratings: { s1: 4, s2: 5 } }, { ratings: { s1: 2 } }, { ratings: { s2: 3 } }],
  },
  minHeight: (def) => scaleCardHeight(Array.isArray(def.statements) ? def.statements.length : 0),
};
