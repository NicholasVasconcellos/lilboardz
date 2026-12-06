/**
 * Multiple choice activity (plan 02, kind `choice`). Pure; no yjs.
 * Answers store option positions, so structural edits (add, remove, reorder options or
 * change the answer limit) need Stop + Reset; option text, display and common fields are live.
 */
import { z } from "zod";
import { cleanText } from "../text";
import { countPicks, sharePercent } from "../tally";
import { MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, ExportRow } from "./registry";
import { CommonDef } from "./types";

export const MIN_CHOICE_OPTIONS = 2;
export const MAX_CHOICE_OPTIONS = 12;
export const MAX_CHOICE_OPTION_TEXT = 80; // same as MAX_POLL_OPTION
export const MAX_CHOICE_VOTES = 20; // picks per person; same as MAX_VOTES_PER_PERSON
/** Answers stamped later than closedAt + this are ignored (same allowance as TIMER_SKEW_MS). */
const CLOSE_SKEW_MS = 5 * 60 * 1000;

/** Already-clean text: writers call cleanText first, readers reject anything else. */
const clean = (max: number) =>
  z
    .string()
    .min(1)
    .max(max * 2) // UTF-16 units; the refine checks code points
    .refine((s) => cleanText(s, max) === s, "text has control characters, outer spaces or is too long");

/** One option. An object so a quiz can add `correct` and a later plan an image. No id: answers store positions. */
export const ChoiceOption = z.object({ text: clean(MAX_CHOICE_OPTION_TEXT) });
export type ChoiceOption = z.infer<typeof ChoiceOption>;

export const ChoiceDef = CommonDef.extend({
  kind: z.literal("choice"),
  options: z.array(ChoiceOption).min(MIN_CHOICE_OPTIONS).max(MAX_CHOICE_OPTIONS),
  /** Picks per person; 1 = single choice. Effective limit is min(maxVotes, options). */
  maxVotes: z.number().int().min(1).max(MAX_CHOICE_VOTES).default(1),
  showAs: z.enum(["count", "percent"]).default("count"),
  /** Donut only draws for single choice on a wide card; otherwise bars. */
  chart: z.enum(["bars", "donut"]).default("bars"),
});
export type ChoiceDef = z.infer<typeof ChoiceDef>;

/** One participant's data: 0-based option positions, at least one. Withdrawing deletes the key. */
export const ChoiceResponse = z.object({
  picks: z.array(z.number().int().min(0).max(MAX_CHOICE_OPTIONS - 1)).min(1).max(MAX_CHOICE_VOTES),
});
export type ChoiceResponse = z.infer<typeof ChoiceResponse>;

/** Snapshot data on the board card. Counts only: no names, no keys. */
export const ChoiceResults = z.object({
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  votes: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_CHOICE_OPTIONS),
  /** By option position. */
  counts: z.array(z.number().int().min(0).max(MAX_RESPONDENTS)).max(MAX_CHOICE_OPTIONS),
  /** Share of respondents per option (0..100); can add up to more than 100 with several picks. */
  percents: z.array(z.number().int().min(0).max(100)).max(MAX_CHOICE_OPTIONS),
});
export type ChoiceResults = z.infer<typeof ChoiceResults>;

/** Picks one person may make. */
export const choiceLimit = (def: Pick<ChoiceDef, "maxVotes" | "options">) => Math.max(1, Math.min(def.maxVotes, def.options.length));

/** Whether a def may draw as a donut. */
export const choiceDonut = (def: Pick<ChoiceDef, "maxVotes" | "chart">) => def.chart === "donut" && def.maxVotes === 1;

export const choicePercent = sharePercent;

/** Start is allowed: a user-facing reason, or null. Defs that parse are always ready. */
export function choiceReady(def: { title?: unknown; options?: unknown }): string | null {
  if (!cleanText(def.title, 200)) return "Add a question";
  const opts = Array.isArray(def.options) ? def.options : [];
  const filled = opts.filter((o) => cleanText(typeof o === "string" ? o : (o as { text?: unknown })?.text, MAX_CHOICE_OPTION_TEXT));
  return filled.length < MIN_CHOICE_OPTIONS ? "Add at least 2 options" : null;
}

/**
 * Clean raw editor or MCP input: cleanText on options, drop empty ones, cut to 12, clamp
 * maxVotes, donut becomes bars with several picks. Returns input for ChoiceDef.parse.
 */
export function cleanChoiceDef(raw: Record<string, unknown>): Record<string, unknown> {
  const opts = Array.isArray(raw.options) ? raw.options : [];
  const options = opts
    .map((o) => cleanText(typeof o === "string" ? o : (o as { text?: unknown } | null)?.text, MAX_CHOICE_OPTION_TEXT))
    .filter((t) => t.length > 0)
    .slice(0, MAX_CHOICE_OPTIONS)
    .map((text) => ({ text }));
  const mv = typeof raw.maxVotes === "number" && Number.isFinite(raw.maxVotes) ? Math.round(raw.maxVotes) : 1;
  const maxVotes = Math.max(1, Math.min(MAX_CHOICE_VOTES, mv));
  const out: Record<string, unknown> = { ...raw, kind: "choice", title: cleanText(raw.title, 200), options, maxVotes };
  if (maxVotes > 1 && out.chart === "donut") out.chart = "bars";
  return out;
}

/** Strict check for a new answer: positions in range, no repeats, within the limit. */
export function checkChoice(def: ChoiceDef, data: ChoiceResponse): true | string {
  const n = def.options.length;
  const seen = new Set<number>();
  for (const i of data.picks) {
    if (i >= n) return `option must be 0 to ${n - 1}`;
    if (seen.has(i)) return "each option can be picked once";
    seen.add(i);
  }
  const k = choiceLimit(def);
  if (data.picks.length > k) return k === 1 ? "only 1 pick per person" : `only ${k} picks per person`;
  return true;
}

/** Lenient read of one answer: drop out-of-range and repeats, keep the first K. */
export function readChoicePicks(def: ChoiceDef, data: unknown): number[] {
  const r = ChoiceResponse.safeParse(data);
  if (!r.success) return [];
  const out: number[] = [];
  for (const i of r.data.picks) if (i < def.options.length && !out.includes(i)) out.push(i);
  return out.slice(0, choiceLimit(def));
}

/** One export or summary line per option. */
export function choiceRows(def: ChoiceDef, results: ChoiceResults | null): Array<{ text: string; count: number; percent: number }> {
  return def.options.map((o, i) => {
    const count = results?.counts[i] ?? 0;
    return { text: o.text, count, percent: results ? choicePercent(count, results.respondents) : 0 };
  });
}

export const choiceKind: ActivityKind<ChoiceDef, ChoiceResponse, ChoiceResults> = {
  kind: "choice",
  label: "Multiple choice",
  def: ChoiceDef,
  response: ChoiceResponse,
  results: ChoiceResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "anonymous", "hideResults", "presenterCanAnswer", "showAs", "chart"],
  // Answers store option positions: option text may change, the count may not.
  liveChange: (f, a, b) => (f === "options" ? a.options.length === b.options.length : undefined),
  defaults: () =>
    ChoiceDef.parse({ kind: "choice", title: "Your question", options: [{ text: "Option 1" }, { text: "Option 2" }] }),
  check: checkChoice,
  aggregate(def, responses, ctx) {
    const byKey = new Map<string, number[]>();
    for (const { key, env } of responses) {
      if (env.rev !== ctx.revision) continue;
      if (ctx.closedAt !== null && env.at > ctx.closedAt + CLOSE_SKEW_MS) continue; // sent after Stop
      const picks = readChoicePicks(def, env.data);
      if (picks.length) byKey.set(key, picks);
      else byKey.delete(key);
    }
    const people = [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, MAX_RESPONDENTS);
    const counts = countPicks(
      people.map(([, p]) => p),
      def.options.length,
    );
    const respondents = people.length;
    return {
      respondents,
      votes: counts.reduce((a, b) => a + b, 0),
      counts,
      percents: counts.map((c) => choicePercent(c, respondents)),
    };
  },
  exportRows(def, results): ExportRow[] {
    return choiceRows(def, results).map((r) => ({ text: `${r.text} · ${r.count} (${r.percent}%)` })); // no value: stickyText would append it again
  },
  csvRows(def, results) {
    return [["option", "count", "percent"], ...choiceRows(def, results).map((r) => [r.text, String(r.count), String(r.percent)])];
  },
  input: CommonDef.extend({
    kind: z.literal("choice"),
    options: z
      .array(z.union([z.string().max(MAX_CHOICE_OPTION_TEXT * 2), z.object({ text: z.string().max(MAX_CHOICE_OPTION_TEXT * 2) })]))
      .min(MIN_CHOICE_OPTIONS)
      .max(MAX_CHOICE_OPTIONS)
      .describe("2 to 12 option texts (strings or { text })"),
    maxVotes: z.number().int().min(1).max(MAX_CHOICE_VOTES).optional().describe("Picks per person (default 1), capped at the number of options"),
    showAs: z.enum(["count", "percent"]).optional(),
    chart: z.enum(["bars", "donut"]).optional().describe("donut only with maxVotes 1"),
  }),
  fromInput(input: Record<string, unknown>) {
    const raw = cleanChoiceDef(input);
    const why = choiceReady(raw);
    if (why) throw new z.ZodError([{ code: "custom", path: ["def", "options"], message: why, input: input.options }]);
    return ChoiceDef.parse(raw);
  },
  examples: {
    def: {
      kind: "choice",
      title: "Where do we eat?",
      options: [{ text: "Pizza" }, { text: "Salad" }, { text: "Tacos" }],
      maxVotes: 1,
      showAs: "count",
      chart: "bars",
      anonymous: true,
      hideResults: false,
      presenterCanAnswer: false,
    },
    responses: [{ picks: [0] }, { picks: [2] }, { picks: [0] }],
  },
};
