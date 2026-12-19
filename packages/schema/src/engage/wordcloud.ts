/**
 * Word cloud activity (plan 04). Participants send a few short words; the cloud shows
 * words sent by more people bigger. Pure; no yjs.
 *
 * Moderation (hide, merge) lives in the def on the board (`hidden`, `merges`): undoable,
 * kept across resets, republished live. MCP reaches it through `activity` kind_op, which
 * runs `defAction` (a pure def edit) instead of writing facilitator keys.
 */
import { z } from "zod";
import type { ColorName } from "../colors";
import { cleanText } from "../text";
import { MAX_RESPONDENTS } from "./constants";
import { OPEN_CLOSE_SKEW_MS } from "./open";
import type { ActivityKind, AggregateCtx, ExportRow } from "./registry";
import { CommonDef } from "./types";
import { fnv1a } from "./wordcloudLayout";

export const WORDCLOUD_KIND = "wordcloud";
export const MAX_WORD_CHARS = 30; // code points, after normalization
export const MAX_WORDS_PER_PERSON = 10;
export const DEFAULT_WORDS_PER_PERSON = 3;
export const MIN_WORDS_SHOWN = 10;
export const MAX_WORDS_SHOWN = 100; // also the results snapshot cap
export const DEFAULT_WORDS_SHOWN = 50;
export const MAX_HIDDEN_WORDS = 200;
export const MAX_MERGES = 200;
export const MAX_MERGE_HOPS = 8;
export const MAX_COMBINING_RUN = 2;
/** Raw entry length accepted in a response (UTF-16 units); normalized again on every read. */
export const MAX_RAW_WORD = 2 * MAX_WORD_CHARS;

/** Word colors, painted with the active theme's palette. Index = fnv1a(key) % length. */
export const CLOUD_COLORS: readonly ColorName[] = ["blue", "violet", "pink", "orange", "green", "red", "light-blue", "light-green"];
export const cloudColor = (key: string): ColorName => CLOUD_COLORS[fnv1a(key) % CLOUD_COLORS.length]!;

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

// Fixed edge punctuation list (not \p{P}: that would eat emoji, "c++", "#1").
const EDGE = `.,;:!?"'()[\\]{}…¡¿«»“”‘’`;
const EDGE_START = new RegExp(`^[${EDGE}]+`);
const EDGE_END = new RegExp(`[${EDGE}]+$`);
const INVISIBLE = /[\u00ad\u200b\u2060\ufeff]/g;
const COMBINING_RUN = /([\u0300-\u036f]{2})[\u0300-\u036f]+/g;

/** Display text and group key of one entry, or null when nothing is left. */
export function normalizeWord(raw: unknown): { key: string; text: string } | null {
  let s = cleanText(raw, 4 * MAX_WORD_CHARS);
  if (!s) return null;
  s = s.normalize("NFKC");
  s = s.replace(INVISIBLE, "");
  s = s.replace(COMBINING_RUN, "$1");
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(EDGE_START, "").replace(EDGE_END, "").trim();
  s = [...s].slice(0, MAX_WORD_CHARS).join("").trim();
  if (!s) return null;
  let key = s.toLowerCase().normalize("NFKC");
  // Rare expanding characters can grow the key past WordKey's cap; cut on code points.
  while (key.length > MAX_RAW_WORD) key = [...key].slice(0, -1).join("");
  return key ? { key, text: s } : null;
}

/** Split typed text into entries on `,` `;` and line breaks (paste of "fast, fun, free"). */
export function splitEntries(text: string): string[] {
  return text.split(/[,;\n\r]+/).map((t) => t.trim()).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

export const WordKey = z.string().min(1).max(MAX_RAW_WORD);
export const WordMerge = z.object({ from: WordKey, into: WordKey });
export type WordMerge = z.infer<typeof WordMerge>;

export const WordCloudDef = CommonDef.extend({
  kind: z.literal(WORDCLOUD_KIND),
  maxPerPerson: z.number().int().min(1).max(MAX_WORDS_PER_PERSON).default(DEFAULT_WORDS_PER_PERSON),
  maxWords: z.number().int().min(MIN_WORDS_SHOWN).max(MAX_WORDS_SHOWN).default(DEFAULT_WORDS_SHOWN),
  /** Group keys never shown or counted. */
  hidden: z.array(WordKey).max(MAX_HIDDEN_WORDS).default([]),
  /** `from` is counted as `into`. Keys, not display text. */
  merges: z.array(WordMerge).max(MAX_MERGES).default([]),
});
export type WordCloudDef = z.infer<typeof WordCloudDef>;

export const WordCloudResponse = z.object({
  /** Raw entries as typed. Normalized again on every read. */
  words: z.array(z.string().min(1).max(MAX_RAW_WORD)).max(MAX_WORDS_PER_PERSON),
});
export type WordCloudResponse = z.infer<typeof WordCloudResponse>;

export const CloudWordSchema = z.object({
  key: WordKey,
  text: z.string().min(1).max(MAX_RAW_WORD),
  count: z.number().int().min(1).max(MAX_RESPONDENTS),
});
export const WordCloudResults = z.object({
  /** People with at least one counted word. */
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** Counted entries (also of words past the cap). */
  total: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_WORDS_PER_PERSON),
  /** Different words (groups), also past the cap. */
  unique: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_WORDS_PER_PERSON),
  /** Top MAX_WORDS_SHOWN groups: count desc, then key asc (code-unit order). */
  words: z.array(CloudWordSchema).max(MAX_WORDS_SHOWN),
});
export type WordCloudResults = z.infer<typeof WordCloudResults>;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

/** Merge resolver: follows `from -> into` up to MAX_MERGE_HOPS; cycles stop. */
export function mergeResolver(merges: readonly WordMerge[]): (key: string) => string {
  const to = new Map<string, string>();
  for (const m of merges) if (m.from !== m.into) to.set(m.from, m.into);
  return (key) => {
    let k = key;
    const seen = new Set([k]);
    for (let i = 0; i < MAX_MERGE_HOPS; i++) {
      const n = to.get(k);
      if (n === undefined || seen.has(n)) break;
      k = n;
      seen.add(n);
    }
    return k;
  };
}

/** One person's counted entries (normalized, merged, deduped, hidden out, capped). */
export function countedWords(def: Pick<WordCloudDef, "hidden" | "merges" | "maxPerPerson">, words: unknown): Array<{ key: string; text: string; own: boolean }> {
  if (!Array.isArray(words)) return [];
  const hidden = new Set(def.hidden);
  const resolve = mergeResolver(def.merges);
  const out: Array<{ key: string; text: string; own: boolean }> = [];
  const mine = new Set<string>();
  for (const raw of words.slice(0, MAX_WORDS_PER_PERSON)) {
    if (mine.size >= def.maxPerPerson) break;
    const n = normalizeWord(raw);
    if (!n) continue;
    const k = resolve(n.key);
    if (hidden.has(k) || hidden.has(n.key) || mine.has(k)) continue;
    mine.add(k);
    out.push({ key: k, text: n.text, own: n.key === k });
  }
  return out;
}

/**
 * Closed snapshots are recomputed (Hide/Merge after Stop), so answers stamped after the close
 * (plus clock skew) are dropped here, as open-ended does.
 */
export function aggregateWords(
  def: WordCloudDef,
  responses: ReadonlyArray<{ key: string; env: { data: unknown; at?: number } }>,
  ctx?: Pick<AggregateCtx, "state" | "closedAt">,
): WordCloudResults {
  const groups = new Map<string, { count: number; variants: Map<string, number> }>();
  let respondents = 0;
  let total = 0;
  const late = ctx?.state === "closed" && ctx.closedAt !== null ? ctx.closedAt + OPEN_CLOSE_SKEW_MS : Infinity;
  const sorted = [...responses].sort((a, b) => cmp(a.key, b.key));
  for (const r of sorted) {
    if ((r?.env?.at ?? 0) > late) continue;
    const data = r?.env?.data as { words?: unknown } | undefined;
    const mine = countedWords(def, data?.words);
    for (const w of mine) {
      let g = groups.get(w.key);
      if (!g) groups.set(w.key, (g = { count: 0, variants: new Map() }));
      g.count++;
      if (w.own) g.variants.set(w.text, (g.variants.get(w.text) ?? 0) + 1);
      total++;
    }
    if (mine.length > 0) respondents++;
  }
  const words = [...groups.entries()].map(([key, g]) => {
    let text = "";
    let best = 0;
    for (const [t, n] of g.variants) if (n > best || (n === best && cmp(t, text) < 0)) [text, best] = [t, n];
    return { key, text: text || key, count: Math.min(g.count, MAX_RESPONDENTS) };
  });
  words.sort((a, b) => b.count - a.count || cmp(a.key, b.key));
  return {
    respondents: Math.min(respondents, MAX_RESPONDENTS),
    total: Math.min(total, MAX_RESPONDENTS * MAX_WORDS_PER_PERSON),
    unique: Math.min(words.length, MAX_RESPONDENTS * MAX_WORDS_PER_PERSON),
    words: words.slice(0, MAX_WORDS_SHOWN),
  };
}

export function wordcloudRows(def: WordCloudDef, results: WordCloudResults): ExportRow[] {
  // Sticky text is `word (n)` for n > 1 (stickyText adds the value), the plain word for 1.
  return results.words.slice(0, def.maxWords).map((w) => ({
    text: w.text,
    color: cloudColor(w.key),
    ...(w.count > 1 ? { value: w.count } : {}),
  }));
}

export function wordcloudCsv(def: WordCloudDef, results: WordCloudResults): string[][] {
  return [["word", "count"], ...results.words.slice(0, def.maxWords).map((w) => [w.text, String(w.count)])];
}

// ---------------------------------------------------------------------------
// Moderation (pure def edits; return a new def, never mutate)
// ---------------------------------------------------------------------------

export class WordCloudLimitError extends Error {}

/** Group key for user input (display text or key); null when nothing is left. */
export const wordKey = (w: unknown): string | null => normalizeWord(w)?.key ?? null;

export function hideWord(def: WordCloudDef, key: string): WordCloudDef {
  if (def.hidden.includes(key)) return def;
  if (def.hidden.length >= MAX_HIDDEN_WORDS) throw new WordCloudLimitError(`at most ${MAX_HIDDEN_WORDS} hidden words`);
  return { ...def, hidden: [...def.hidden, key] };
}

export function unhideWord(def: WordCloudDef, key: string): WordCloudDef {
  return def.hidden.includes(key) ? { ...def, hidden: def.hidden.filter((k) => k !== key) } : def;
}

/** Count every `from` as `into`. Earlier merges that targeted a `from` now point at `into`. */
export function mergeWords(def: WordCloudDef, from: readonly string[], into: string): WordCloudDef {
  const sources = new Set(from.filter((f) => f !== into));
  if (!sources.size) return def;
  const kept = def.merges
    .filter((m) => !sources.has(m.from) && m.from !== into)
    .map((m) => (sources.has(m.into) ? { from: m.from, into } : m))
    .filter((m) => m.from !== m.into);
  const merges = [...kept, ...[...sources].map((f) => ({ from: f, into }))];
  if (merges.length > MAX_MERGES) throw new WordCloudLimitError(`at most ${MAX_MERGES} merged words`);
  return { ...def, merges };
}

export function unmergeWord(def: WordCloudDef, from: string): WordCloudDef {
  return def.merges.some((m) => m.from === from) ? { ...def, merges: def.merges.filter((m) => m.from !== from) } : def;
}

const opWords = z.array(z.string().min(1).max(MAX_RAW_WORD)).min(1).max(20);
export const WordCloudOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("hide"), words: opWords }),
  z.object({ op: z.literal("unhide"), words: opWords }),
  z.object({ op: z.literal("merge"), from: opWords, into: z.string().min(1).max(MAX_RAW_WORD) }),
  z.object({ op: z.literal("unmerge"), words: opWords }),
]);
export type WordCloudOp = z.infer<typeof WordCloudOp>;

const keyOrThrow = (w: string) => {
  const k = wordKey(w);
  if (!k) throw new WordCloudLimitError(`"${cleanText(w, 40)}" has no letters to match`);
  return k;
};

export function applyWordCloudOp(def: WordCloudDef, op: WordCloudOp): WordCloudDef {
  switch (op.op) {
    case "hide":
      return op.words.map(keyOrThrow).reduce(hideWord, def);
    case "unhide":
      return op.words.map(keyOrThrow).reduce(unhideWord, def);
    case "merge":
      return mergeWords(def, op.from.map(keyOrThrow), keyOrThrow(op.into));
    case "unmerge":
      return op.words.map(keyOrThrow).reduce(unmergeWord, def);
  }
}

/**
 * New answers only: within the current limit. Not applied when reading, so lowering maxPerPerson
 * while open keeps earlier answers (`countedWords` counts their first words).
 */
export function checkWordsSubmit(def: WordCloudDef, data: WordCloudResponse): true | string {
  if (data.words.length > def.maxPerPerson) return def.maxPerPerson === 1 ? "only one word per person" : `only ${def.maxPerPerson} words per person`;
  return true;
}

/** Response check against the def: something to count, no duplicates. */
export function checkWords(_def: WordCloudDef, data: WordCloudResponse): true | string {
  const seen = new Set<string>();
  for (const w of data.words) {
    const n = normalizeWord(w);
    if (!n) return "each word needs at least one letter, digit or emoji";
    if (seen.has(n.key)) return `"${n.text}" is in the list twice`;
    seen.add(n.key);
  }
  return true;
}

export const wordcloudKind: ActivityKind<WordCloudDef, WordCloudResponse, WordCloudResults> = {
  kind: WORDCLOUD_KIND,
  label: "Word cloud",
  def: WordCloudDef,
  response: WordCloudResponse,
  results: WordCloudResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "anonymous", "hideResults", "presenterCanAnswer", "maxPerPerson", "maxWords", "hidden", "merges"],
  defaults: () => WordCloudDef.parse({ kind: WORDCLOUD_KIND, title: "What word comes to mind?" }),
  aggregate: (def, responses, ctx) => aggregateWords(def, responses, ctx),
  exportRows: wordcloudRows,
  csvRows: wordcloudCsv,
  check: checkWords,
  checkSubmit: checkWordsSubmit,
  // Hide/Merge after Stop update the closed card, export and CSV (aggregate drops late answers).
  refreshClosed: true,
  defAction: {
    schema: WordCloudOp,
    apply: (def, op) => applyWordCloudOp(def, op),
  },
  examples: {
    def: { kind: WORDCLOUD_KIND, title: "One word for this sprint?", anonymous: true, hideResults: false, presenterCanAnswer: false, maxPerPerson: 3, maxWords: 50, hidden: [], merges: [] },
    responses: [{ words: ["Focus", "teamwork"] }, { words: ["focus"] }, { words: ["Tired", "focus!"] }],
  },
};
