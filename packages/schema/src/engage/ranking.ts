/**
 * Ranking activity (plan 06): participants put 2 to 10 items in order, best first.
 * Consensus = ascending average position. On a partial ballot the unranked items share
 * the positions that are left (standard tied-rank rule), so every ballot sums to N(N+1)/2
 * and complete ballots reduce to a plain Borda count. Pure; no yjs.
 */
import { z } from "zod";
import { randomId } from "../ids";
import { cleanText } from "../text";
import { MAX_ACTIVITY_TITLE, MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, ExportRow, ResponseEntry } from "./registry";
import { CommonDef } from "./types";

export const MIN_RANK_ITEMS = 2;
export const MAX_RANK_ITEMS = 10;
export const MAX_RANK_ITEM_TEXT = 80;
/** Card height for `n` items (plan 06, 3.1 sizing rule: 96 + 44 per item). */
export const rankingCardHeight = (n: number) => 96 + 44 * n;
export const RANK_ITEM_ID_LEN = 6;
/** No "|" so ids can never collide with response key parts. */
export const RANK_ITEM_ID = /^[A-Za-z0-9]{1,16}$/;

const itemId = z.string().regex(RANK_ITEM_ID);
const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;
const count = z.number().int().min(0).max(MAX_RESPONDENTS);

export const RankItem = z.object({ id: itemId, text: z.string().min(1).max(MAX_RANK_ITEM_TEXT) });
export type RankItem = z.infer<typeof RankItem>;

export const RankingDef = CommonDef.extend({
  kind: z.literal("ranking"),
  items: z
    .array(RankItem)
    .min(MIN_RANK_ITEMS)
    .max(MAX_RANK_ITEMS)
    .refine((a) => uniqueIds(a.map((i) => i.id)), "duplicate item id"),
  /** false: the form needs a complete order. Aggregation accepts partial orders either way. */
  allowPartial: z.boolean(),
  /** Shuffle the pool per participant. */
  shuffle: z.boolean(),
});
export type RankingDef = z.infer<typeof RankingDef>;

/** One participant's answer: item ids, best first. */
export const RankingResponse = z.object({
  order: z.array(itemId).min(1).max(MAX_RANK_ITEMS).refine(uniqueIds, "duplicate item"),
});
export type RankingResponse = z.infer<typeof RankingResponse>;

export const RankingRow = z.object({
  id: itemId,
  /** Twice the sum of positions over all counted ballots (integer; halves come from shared positions). */
  sum2: z.number().int().min(0).max(2 * MAX_RANK_ITEMS * MAX_RESPONDENTS),
  /** Ballots that ranked this item explicitly. */
  ranked: count,
  /** dist[p] = ballots that put this item at position p+1. Length = item count. */
  dist: z.array(count).max(MAX_RANK_ITEMS),
  /** 1-based consensus rank; tied rows share it (1, 2, 2, 4). */
  rank: z.number().int().min(1).max(MAX_RANK_ITEMS),
});
export type RankingRow = z.infer<typeof RankingRow>;

export const RankingResults = z.object({
  kind: z.literal("ranking"),
  /** Ballots counted (at least one known item). */
  voters: count,
  /** One row per item of the def used, in consensus order. */
  rows: z.array(RankingRow).max(MAX_RANK_ITEMS),
});
export type RankingResults = z.infer<typeof RankingResults>;

/** Agent input (MCP `create_activity`): plain item texts; ids are generated. */
export const RankingInput = z
  .object({
    kind: z.literal("ranking"),
    title: z.string().min(1).max(MAX_ACTIVITY_TITLE),
    items: z
      .array(z.union([z.string().max(MAX_RANK_ITEM_TEXT), z.object({ id: itemId.optional(), text: z.string().max(MAX_RANK_ITEM_TEXT) })]))
      .min(MIN_RANK_ITEMS)
      .max(MAX_RANK_ITEMS)
      .describe("Items to rank, 2-10 unique texts (ids are generated). {id,text} objects keep their ids."),
    allowPartial: z.boolean().optional().describe("Default false: participants must rank every item"),
    shuffle: z.boolean().optional().describe("Default true: each participant sees the unranked items in a different order"),
    anonymous: z.boolean().optional(),
    hideResults: z.boolean().optional(),
    presenterCanAnswer: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const problem = itemTextsProblem(v.items.map(textOf));
    if (problem) ctx.addIssue({ code: "custom", path: ["items"], message: problem });
    const ids = v.items.flatMap((i) => (typeof i === "string" || !i.id ? [] : [i.id]));
    if (!uniqueIds(ids)) ctx.addIssue({ code: "custom", path: ["items"], message: "duplicate item id" });
  });
export type RankingInput = z.infer<typeof RankingInput>;

const textOf = (i: string | { text: string }) => (typeof i === "string" ? i : i.text);

/** Clean item texts and drop empty ones. */
export const cleanItemTexts = (texts: readonly string[]) =>
  texts.map((t) => cleanText(t, MAX_RANK_ITEM_TEXT)).filter((t) => t.length > 0);

/** Why a list of item texts can't be used, or null. Same rules as the board editor. */
export function itemTextsProblem(texts: readonly string[]): string | null {
  const clean = cleanItemTexts(texts);
  if (clean.length < MIN_RANK_ITEMS) return `needs at least ${MIN_RANK_ITEMS} non-empty items`;
  if (clean.length > MAX_RANK_ITEMS) return `at most ${MAX_RANK_ITEMS} items`;
  const seen = new Set<string>();
  for (const t of clean) {
    const k = t.toLowerCase();
    if (seen.has(k)) return `duplicate item "${t}"`;
    seen.add(k);
  }
  return null;
}

export const newRankItem = (text: string): RankItem => ({ id: randomId(RANK_ITEM_ID_LEN), text });

/** Items with unique ids: given ids are kept, the rest are fresh. */
function itemsFor(entries: ReadonlyArray<string | { id?: string; text: string }>): RankItem[] {
  const used = new Set(entries.flatMap((e) => (typeof e === "string" || !e.id ? [] : [e.id])));
  return entries.map((e) => {
    if (typeof e !== "string" && e.id) return { id: e.id, text: e.text };
    const text = textOf(e);
    let it = newRankItem(text);
    while (used.has(it.id)) it = newRankItem(text);
    used.add(it.id);
    return it;
  });
}

/** MCP input to a def: clean texts, generate ids, fill defaults. Throws when the texts are unusable. */
export function rankingDefFromInput(input: RankingInput): RankingDef {
  const problem = itemTextsProblem(input.items.map(textOf));
  if (problem) throw new Error(problem);
  const kept = input.items
    .map((i) => (typeof i === "string" ? { text: i } : i))
    .map((i) => ({ ...i, text: cleanText(i.text, MAX_RANK_ITEM_TEXT) }))
    .filter((i) => i.text.length > 0);
  return RankingDef.parse({
    kind: "ranking",
    title: cleanText(input.title, MAX_ACTIVITY_TITLE),
    items: itemsFor(kept),
    allowPartial: input.allowPartial ?? false,
    shuffle: input.shuffle ?? true,
    anonymous: input.anonymous ?? true,
    hideResults: input.hideResults ?? false,
    presenterCanAnswer: input.presenterCanAnswer ?? false,
  });
}

/** Strict check for a new answer (join form, MCP): known ids, complete unless partial is allowed. */
export function checkRankingAnswer(def: RankingDef, data: RankingResponse): true | string {
  const ids = new Set(def.items.map((i) => i.id));
  const unknown = data.order.filter((id) => !ids.has(id));
  const valid = def.items.map((i) => `${i.id} (${i.text})`).join(", ");
  if (unknown.length) return `unknown item id ${unknown.join(", ")}; valid ids: ${valid}`;
  if (!def.allowPartial && data.order.length !== def.items.length) {
    return `rank all ${def.items.length} items (partial ranking is off); valid ids: ${valid}`;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function aggregateRanking(def: RankingDef, responses: ResponseEntry<unknown>[]): RankingResults {
  const N = def.items.length;
  const index = new Map(def.items.map((it, i) => [it.id, i]));
  const sum2 = new Array<number>(N).fill(0);
  const ranked = new Array<number>(N).fill(0);
  const dist = def.items.map(() => new Array<number>(N).fill(0));
  const seen = new Set<string>();
  let voters = 0;

  // Deterministic input order and cap, even if the caller did not do it.
  for (const { key, env } of [...responses].sort(byKey)) {
    if (voters >= MAX_RESPONDENTS) break;
    if (seen.has(key)) continue; // duplicate key: first wins
    seen.add(key);
    const parsed = RankingResponse.safeParse(env?.data);
    if (!parsed.success) continue;
    const order: number[] = [];
    const used = new Set<number>();
    for (const id of parsed.data.order) {
      const i = index.get(id);
      if (i === undefined || used.has(i)) continue; // removed since, or repeated
      used.add(i);
      order.push(i);
    }
    if (order.length === 0) continue; // nothing left: not a voter
    voters++;
    order.forEach((i, p) => {
      sum2[i]! += 2 * (p + 1);
      ranked[i]!++;
      dist[i]![p]!++;
    });
    const rest2 = order.length + 1 + N; // 2 * mean(k+1 .. N)
    for (let i = 0; i < N; i++) if (!used.has(i)) sum2[i]! += rest2;
  }

  // Lower sum2, then more first places, then more explicit rankings, then definition order.
  const idx = def.items
    .map((_, i) => i)
    .sort((a, b) => sum2[a]! - sum2[b]! || dist[b]![0]! - dist[a]![0]! || ranked[b]! - ranked[a]! || a - b);
  // Rank by sum2 only: tied rows share the rank of the first of them (1, 2, 2, 4).
  let rank = 1;
  const rows = idx.map((i, pos) => {
    if (pos > 0 && sum2[i] !== sum2[idx[pos - 1]!]) rank = pos + 1;
    return { id: def.items[i]!.id, sum2: sum2[i]!, ranked: ranked[i]!, dist: dist[i]!, rank };
  });
  return { kind: "ranking", voters, rows };
}

// ---------------------------------------------------------------------------
// Display helpers (card, join page, MCP, export)
// ---------------------------------------------------------------------------

export const avgPosition = (row: Pick<RankingRow, "sum2">, voters: number): number | null =>
  voters ? row.sum2 / (2 * voters) : null;
export const bordaPoints = (row: Pick<RankingRow, "sum2">, voters: number, n: number): number =>
  voters * (n + 1) - row.sum2 / 2;
export const formatAvg = (x: number): string => (Math.round(x * 10) / 10).toFixed(1);

export interface RankingViewRow {
  id: string;
  text: string;
  /** null: no number shown (no data, or item added after the last snapshot). */
  rank: number | null;
  tied: boolean;
  avg: number | null;
  /** 0..1, best possible = 1. */
  share: number;
  row: RankingRow | null;
}
export interface RankingView {
  /** false: definition order, no numbers. */
  ranked: boolean;
  voters: number;
  rows: RankingViewRow[];
}

/**
 * Snapshot for display: rows whose id is in the current def, then def items without a row.
 * Definition order when results are missing, invalid or have no voters.
 */
export function rankingView(def: RankingDef, results: unknown): RankingView {
  const parsed = RankingResults.safeParse(results);
  const plain = (): RankingView => ({
    ranked: false,
    voters: 0,
    rows: def.items.map((it) => ({ id: it.id, text: it.text, rank: null, tied: false, avg: null, share: 0, row: null })),
  });
  if (!parsed.success || parsed.data.voters === 0) return plain();
  const { voters } = parsed.data;
  const N = def.items.length;
  const text = new Map(def.items.map((it) => [it.id, it.text]));
  const kept = parsed.data.rows.filter((r) => text.has(r.id));
  const counts = new Map<number, number>();
  for (const r of kept) counts.set(r.rank, (counts.get(r.rank) ?? 0) + 1);
  const rows: RankingViewRow[] = kept.map((r) => {
    const avg = avgPosition(r, voters)!;
    return {
      id: r.id,
      text: text.get(r.id)!,
      rank: r.rank,
      tied: (counts.get(r.rank) ?? 0) > 1,
      avg,
      share: N > 1 ? Math.max(0, Math.min(1, (N - avg) / (N - 1))) : 1,
      row: r,
    };
  });
  const have = new Set(kept.map((r) => r.id));
  for (const it of def.items) {
    if (!have.has(it.id)) rows.push({ id: it.id, text: it.text, rank: null, tied: false, avg: null, share: 0, row: null });
  }
  return { ranked: true, voters, rows };
}

export const rankLabel = (r: Pick<RankingViewRow, "rank" | "tied">) => (r.rank === null ? "" : `${r.rank}${r.tied ? "=" : ""}`);

export function rankingExportRows(def: RankingDef, results: RankingResults): ExportRow[] {
  const v = rankingView(def, results);
  if (!v.ranked) return def.items.map((it) => ({ text: it.text }));
  return v.rows.map((r) =>
    r.rank === null || r.avg === null
      ? { text: r.text }
      : { text: `${rankLabel(r)}. ${r.text} (avg ${formatAvg(r.avg)})` },
  );
}

export function rankingCsvRows(def: RankingDef, results: RankingResults): string[][] {
  const v = rankingView(def, results);
  const N = def.items.length;
  const head = ["rank", "item", "average position", "points", "ranked by", "first place"];
  return [
    head,
    ...v.rows.map((r) => [
      rankLabel(r),
      r.text,
      r.avg === null ? "" : formatAvg(r.avg),
      r.row ? String(bordaPoints(r.row, v.voters, N)) : "",
      r.row ? String(r.row.ranked) : "",
      r.row ? String(r.row.dist[0] ?? 0) : "",
    ]),
  ];
}

/** Drop ids not in the def and repeated ids (form state after a republish). */
export function reconcileOrder(order: readonly string[], def: RankingDef): string[] {
  const ids = new Set(def.items.map((i) => i.id));
  const out: string[] = [];
  for (const id of order) if (ids.has(id) && !out.includes(id)) out.push(id);
  return out;
}

/** Deterministic Fisher-Yates with a string-seeded PRNG (no Math.random). */
export function shuffledItems(def: RankingDef, seed: string): RankItem[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  const next = () => {
    // mulberry32
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...def.items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export const rankingKind: ActivityKind<RankingDef, RankingResponse, RankingResults> = {
  kind: "ranking",
  label: "Ranking",
  def: RankingDef,
  response: RankingResponse,
  results: RankingResults,
  keys: "single",
  canChange: true,
  // Items have stable ids, so renames, removals and new items are safe while open.
  liveFields: ["title", "anonymous", "hideResults", "presenterCanAnswer", "items", "allowPartial", "shuffle"],
  defaults: () =>
    RankingDef.parse({
      kind: "ranking",
      title: "Rank these in order",
      items: itemsFor(["Option 1", "Option 2", "Option 3"]),
      allowPartial: false,
      shuffle: true,
    }),
  aggregate: (def, entries) => aggregateRanking(def, entries),
  exportRows: rankingExportRows,
  csvRows: rankingCsvRows,
  input: RankingInput,
  fromInput: (i: RankingInput) => rankingDefFromInput(i),
  checkSubmit: checkRankingAnswer,
  examples: {
    def: {
      kind: "ranking",
      title: "What should we build first?",
      items: [
        { id: "srch01", text: "Search" },
        { id: "offl02", text: "Offline mode" },
        { id: "dark03", text: "Dark theme" },
      ],
      allowPartial: false,
      shuffle: true,
      anonymous: true,
      hideResults: false,
      presenterCanAnswer: false,
    },
    responses: [{ order: ["srch01", "offl02", "dark03"] }, { order: ["offl02", "srch01", "dark03"] }, { order: ["srch01", "dark03", "offl02"] }],
  },
  minHeight: (def) => rankingCardHeight(Array.isArray(def.items) ? def.items.length : 0),
};
