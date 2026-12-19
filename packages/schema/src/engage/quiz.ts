/**
 * Quiz and leaderboard (plan 08), kinds `quiz` and `leaderboard`. Pure; no yjs.
 *
 * A quiz has 2 to 6 options (02's `ChoiceOption`), one or more correct (by position), an
 * optional time limit and a speed bonus. The correct positions never leave the board until
 * the reveal: the published def is `redactQuiz(def)` (`toPublic`).
 *
 * Players write `${id}|${participantKey}` -> answer `{ option, elapsedMs }`. A bridge (host
 * tab or MCP call) stamps each answer once: `${id}|stamp|${participantKey}` -> `{ option, ms }`
 * with the time it measured. Scores come from stamps only, so an answer changed after its
 * stamp has no effect. Participants can write any key, so bridges sign stamps (`StampSeal`,
 * keyed by the board id) and count only signed stamps of this revision written before the close.
 *
 * The leaderboard has no responses: `derive` sums the revealed quiz results of the session.
 */
import { z } from "zod";
import { HEX, KEY, cleanText } from "../text";
import { ChoiceOption, MAX_CHOICE_OPTION_TEXT } from "./choice";
import { MAX_ACTIVITY_TITLE, MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, AggregateCtx, ExportRow, ExtraEntry, ResponseEntry, StampInput } from "./registry";
import { STAMP_SIG_RE, type StampSeal } from "./stampAuth";
import { CommonDef, ResponseEnvelope, type PublishedActivity } from "./types";

z.config({ jitless: true });

export const MIN_QUIZ_OPTIONS = 2;
export const MAX_QUIZ_OPTIONS = 6;
export const MIN_QUIZ_SECONDS = 5;
export const MAX_QUIZ_SECONDS = 120;
export const DEFAULT_QUIZ_SECONDS = 30;
export const QUIZ_MAX_POINTS = 1000;
/** A correct answer faster than this gets full points. */
export const QUIZ_INSTANT_MS = 500;
/** Answers that reach the host this long after the limit still count (network delay). */
export const QUIZ_GRACE_MS = 1500;
/** How much faster than the host's own measurement a player's claimed time may be. */
export const QUIZ_LATENCY_ALLOWANCE_MS = 2000;
/**
 * Co-host bridges stamp with their own clock, `closedAt` comes from the closing host's clock:
 * a stamp counts up to this long after the close, so a skewed co-host's legit stamp isn't lost.
 */
export const QUIZ_CLOSE_SKEW_MS = 10_000;
/** Longest elapsed time stored for a quiz without a limit. */
export const MAX_QUIZ_ELAPSED_MS = 24 * 60 * 60 * 1000;
export const MAX_QUIZ_NAME = 24;
export const LEADERBOARD_TOP = 10;
/** Rows kept in a leaderboard snapshot (= MAX_RESPONDENTS). */
export const MAX_LEADERBOARD_ROWS = MAX_RESPONDENTS;
/** Reserved key segment for host stamps: `${id}|stamp|${participantKey}`. */
export const STAMP_SEGMENT = "stamp";
/** Fallback display name (an answer without a name is never stamped, so rarely used). */
const PLAYER = "Player";

const optionIndex = z.number().int().min(0).max(MAX_QUIZ_OPTIONS - 1);
const elapsed = z.number().int().min(0).max(MAX_QUIZ_ELAPSED_MS);

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

export const QuizDef = CommonDef.extend({
  kind: z.literal("quiz"),
  options: z.array(ChoiceOption).min(MIN_QUIZ_OPTIONS).max(MAX_QUIZ_OPTIONS),
  /** Correct option positions. Empty in the copy published to the engage doc until the reveal. */
  correct: z.array(optionIndex).max(MAX_QUIZ_OPTIONS - 1).default([]),
  /** null = no time limit (the host stops it). */
  timeLimitSec: z.number().int().min(MIN_QUIZ_SECONDS).max(MAX_QUIZ_SECONDS).nullable().default(DEFAULT_QUIZ_SECONDS),
  /** More points for faster correct answers (needs a time limit). */
  speedBonus: z.boolean().default(true),
  reveal: z.enum(["manual", "auto"]).default("manual"),
  /** Quiz players always have a nickname. */
  anonymous: z.literal(false).default(false),
  presenterCanAnswer: z.literal(false).default(false),
}).refine(
  (d) => new Set(d.correct).size === d.correct.length && d.correct.every((i) => i < d.options.length),
  "correct must list distinct option positions",
);
export type QuizDef = z.infer<typeof QuizDef>;

/** A player's answer (key `${id}|${participantKey}`). */
export const QuizAnswer = z.object({
  option: optionIndex,
  /** Player-measured ms from the question appearing on the device to the tap. */
  elapsedMs: elapsed,
});
export type QuizAnswer = z.infer<typeof QuizAnswer>;

/** A bridge's stamp (key `${id}|stamp|${participantKey}`), inside a ResponseEnvelope. */
export const QuizStamp = z.object({
  option: optionIndex,
  /** Elapsed ms used for scoring. */
  ms: elapsed,
  /** The bridge's signature (`stampFields`); bridges ignore stamps without a valid one. */
  sig: z.string().regex(STAMP_SIG_RE).optional(),
});
export type QuizStamp = z.infer<typeof QuizStamp>;

export const QuizScore = z.object({
  key: z.string().regex(KEY),
  name: z.string().min(1).max(MAX_QUIZ_NAME * 2),
  color: z.string().regex(HEX).optional(),
  option: optionIndex,
  correct: z.boolean(),
  ms: elapsed,
  points: z.number().int().min(0).max(QUIZ_MAX_POINTS),
});
export type QuizScore = z.infer<typeof QuizScore>;

export const QuizResults = z.object({
  /** EngageSession.id (null outside a session). */
  sessionId: z.string().regex(KEY).nullable(),
  rev: z.number().int().min(0),
  answered: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** Per option, same order as def.options. All zero while open. */
  counts: z.array(z.number().int().min(0).max(MAX_RESPONDENTS)).max(MAX_QUIZ_OPTIONS),
  revealed: z.boolean(),
  /** 0 until revealed. */
  correctCount: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** Empty until revealed. Sorted by points desc, ms asc, key asc. */
  scores: z.array(QuizScore).max(MAX_RESPONDENTS),
  /** Host-clock time the answers lock (openedAt + limit), or null without a limit. Drawing only. */
  endsAt: z.number().int().min(0).nullable(),
  /** Host-clock time it closed (orders quizzes for the leaderboard), or null while open. */
  closedAt: z.number().int().min(0).nullable(),
});
export type QuizResults = z.infer<typeof QuizResults>;

export const LeaderboardDef = CommonDef.extend({
  kind: z.literal("leaderboard"),
  anonymous: z.literal(false).default(false),
  presenterCanAnswer: z.literal(false).default(false),
});
export type LeaderboardDef = z.infer<typeof LeaderboardDef>;

/** Nobody answers a leaderboard. */
export const LeaderboardResponse = z.never();

export const LeaderboardRow = z.object({
  rank: z.number().int().min(1),
  key: z.string().regex(KEY),
  name: z.string().min(1).max(MAX_QUIZ_NAME * 2),
  color: z.string().regex(HEX).optional(),
  points: z.number().int().min(0),
  correct: z.number().int().min(0),
  ms: z.number().int().min(0),
});
export type LeaderboardRow = z.infer<typeof LeaderboardRow>;

export const LeaderboardResults = z.object({
  sessionId: z.string().regex(KEY).nullable(),
  quizzes: z.number().int().min(0),
  players: z.number().int().min(0),
  rows: z.array(LeaderboardRow).max(MAX_LEADERBOARD_ROWS),
});
export type LeaderboardResults = z.infer<typeof LeaderboardResults>;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Option letter: A, B, C ... */
export const quizLetter = (i: number) => String.fromCharCode(65 + i);

/** Start is allowed: a user-facing reason, or null. */
export function quizReady(def: { title?: unknown; options?: unknown; correct?: unknown }): string | null {
  if (!cleanText(def.title, MAX_ACTIVITY_TITLE)) return "Add a question";
  const opts = Array.isArray(def.options) ? def.options : [];
  if (opts.length < MIN_QUIZ_OPTIONS) return "Add at least 2 answers";
  if (opts.some((o) => !cleanText((o as { text?: unknown } | null)?.text, MAX_CHOICE_OPTION_TEXT))) return "Fill in every answer";
  const correct = Array.isArray(def.correct) ? def.correct : [];
  if (!correct.length) return "Mark a correct answer";
  if (correct.some((i) => typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= opts.length) || new Set(correct).size !== correct.length) {
    return "Mark a correct answer";
  }
  if (correct.length >= opts.length) return "Not every answer can be correct";
  return null;
}

/** Points for a correct answer after `ms` (1000 down to 500; Kahoot-style). */
export function quizPoints(def: Pick<QuizDef, "timeLimitSec" | "speedBonus">, ms: number): number {
  if (def.timeLimitSec === null || !def.speedBonus) return QUIZ_MAX_POINTS;
  if (ms < QUIZ_INSTANT_MS) return QUIZ_MAX_POINTS;
  const limit = def.timeLimitSec * 1000;
  return Math.round(QUIZ_MAX_POINTS * (1 - Math.min(ms, limit) / limit / 2));
}

/** The def published to the engage doc before the reveal. */
export const redactQuiz = (def: QuizDef): QuizDef => ({ ...def, correct: [] });

/** Host-clock time the answers lock, or null without a limit. */
export const quizEndsAt = (def: Pick<QuizDef, "timeLimitSec">, pub: Pick<PublishedActivity, "openedAt">): number | null =>
  def.timeLimitSec === null ? null : pub.openedAt + def.timeLimitSec * 1000;

const STAMP_KEY = /^stamp\|([A-Za-z0-9_:-]{1,64})$/;
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The signed fields of a stamp (the seal adds session and activity id). */
const stampFields = (pk: string, env: { rev: number; at: number; name?: string; color?: string }, data: { option: number; ms: number }) =>
  [env.rev, pk, env.at, data.option, data.ms, env.name ?? "", env.color ?? ""];

export interface StampCheck {
  /** Stamps written more than QUIZ_CLOSE_SKEW_MS after this host-clock time (late, or forged) are dropped. */
  closedAt?: number | null;
  /**
   * Bridges: only stamps with a valid signature count. Phones (no key) read every well-formed stamp,
   * so phone-side scores are display only (docs/plans/engagement/quiz-results-trust.md).
   */
  seal?: StampSeal;
}

/** Is this one reserved entry a valid stamp for this revision? Returns the participant key and stamp. */
function validStamp(
  def: Pick<QuizDef, "options">,
  e: ExtraEntry,
  revision: number,
  check: StampCheck,
): { key: string; env: ResponseEnvelope<QuizStamp> } | null {
  const m = STAMP_KEY.exec(e.key);
  if (!m) return null;
  const env = ResponseEnvelope.safeParse(e.value);
  if (!env.success || env.data.rev !== revision) return null;
  if (check.closedAt !== undefined && check.closedAt !== null && env.data.at > check.closedAt + QUIZ_CLOSE_SKEW_MS) return null;
  const data = QuizStamp.safeParse(env.data.data);
  if (!data.success || data.data.option >= def.options.length) return null;
  const name = cleanText(env.data.name, MAX_QUIZ_NAME);
  if (!name) return null;
  if (check.seal && !check.seal.verify(stampFields(m[1]!, env.data, data.data), data.data.sig)) return null;
  const stamped: ResponseEnvelope<QuizStamp> = { rev: env.data.rev, at: env.data.at, name, data: { option: data.data.option, ms: data.data.ms } };
  if (env.data.color) stamped.color = env.data.color;
  return { key: m[1]!, env: stamped };
}

/**
 * Valid stamps of the current revision from reserved entries, sorted by participant key, capped.
 * Junk, stale, late (after `closedAt` plus skew) and, with a seal, unsigned or forged stamps are skipped,
 * so they never take a place under the cap.
 */
export function readStamps(
  def: Pick<QuizDef, "options">,
  extra: ExtraEntry[],
  revision: number,
  check: StampCheck = {},
): Array<{ key: string; env: ResponseEnvelope<QuizStamp> }> {
  const out: Array<{ key: string; env: ResponseEnvelope<QuizStamp> }> = [];
  const sorted = [...extra].sort((a, b) => byCodeUnit(a.key, b.key));
  for (const e of sorted) {
    const s = validStamp(def, e, revision, check);
    if (!s) continue;
    out.push(s);
    if (out.length >= MAX_RESPONDENTS) break;
  }
  return out;
}

/**
 * Stamp new answers (bridge only). The first valid stamp per player is final; an invalid value
 * under a stamp key (junk, stale, unsigned, forged) is replaced. Answers past the time limit
 * plus grace are never stamped. A bridge that saw the question open pulls a claimed time up to
 * its own measurement minus the latency allowance. With a seal, stamps are signed.
 */
export function stampQuiz(
  def: QuizDef,
  pub: Pick<PublishedActivity, "state" | "revision"> & { closedAt?: number | null },
  input: StampInput,
  arrival: (key: string) => number | null,
  now: number,
  sweep = false,
  seal?: StampSeal,
): Array<{ key: string; value: ResponseEnvelope<QuizStamp>; replace?: boolean }> {
  if (pub.state !== "open" && !sweep) return [];
  // Only valid stamps count as stamped or take room: fake ones can neither block nor fill the cap.
  const valid = readStamps(def, input.extra, pub.revision, { closedAt: pub.state === "closed" ? pub.closedAt ?? null : null, seal });
  const stamped = new Set(valid.map((s) => s.key));
  const taken = new Set<string>();
  for (const e of input.extra) {
    const m = STAMP_KEY.exec(e.key);
    if (m) taken.add(m[1]!);
  }
  const limit = def.timeLimitSec === null ? null : def.timeLimitSec * 1000;
  let room = MAX_RESPONDENTS - valid.length;
  const out: Array<{ key: string; value: ResponseEnvelope<QuizStamp>; replace?: boolean }> = [];
  const answers = [...input.responses].sort((a, b) => byCodeUnit(a.key, b.key));
  for (const e of answers) {
    if (room <= 0) break;
    const pk = e.key;
    if (!KEY.test(pk) || stamped.has(pk) || e.env.rev !== pub.revision) continue;
    const a = QuizAnswer.safeParse(e.env.data);
    if (!a.success || a.data.option >= def.options.length) continue;
    const name = cleanText(e.env.name, MAX_QUIZ_NAME);
    if (!name) continue; // nickname required
    const claimed = a.data.elapsedMs;
    const seen = arrival(pk);
    if (limit !== null && (seen ?? claimed) > limit + QUIZ_GRACE_MS) continue; // too late
    let ms = seen === null ? claimed : Math.max(claimed, seen - QUIZ_LATENCY_ALLOWANCE_MS);
    ms = Math.round(clamp(ms, 0, limit ?? MAX_QUIZ_ELAPSED_MS));
    const value: ResponseEnvelope<QuizStamp> = { rev: pub.revision, at: now, name, data: { option: a.data.option, ms } };
    if (e.env.color && HEX.test(e.env.color)) value.color = e.env.color;
    if (seal) value.data.sig = seal.sign(stampFields(pk, value, value.data));
    const w: { key: string; value: ResponseEnvelope<QuizStamp>; replace?: boolean } = { key: `${STAMP_SEGMENT}|${pk}`, value };
    if (taken.has(pk)) w.replace = true;
    out.push(w);
    stamped.add(pk);
    room--;
  }
  return out;
}

/** Board snapshot of one quiz. Open: answered count only. Closed: counts. Revealed: scores. */
export function aggregateQuiz(def: QuizDef, _responses: ResponseEntry[], ctx: AggregateCtx): QuizResults {
  const stamps = readStamps(def, ctx.extra, ctx.revision, { closedAt: ctx.closedAt, seal: ctx.seal });
  const base = {
    sessionId: ctx.sessionId,
    rev: ctx.revision,
    answered: stamps.length,
    endsAt: ctx.openedAt === undefined ? null : quizEndsAt(def, { openedAt: ctx.openedAt }),
    closedAt: ctx.closedAt,
  };
  const zeros = def.options.map(() => 0);
  if (ctx.state === "open") return { ...base, counts: zeros, revealed: false, correctCount: 0, scores: [] };
  const counts = [...zeros];
  for (const s of stamps) counts[s.env.data.option]!++;
  if (!ctx.revealed || def.correct.length === 0) return { ...base, counts, revealed: false, correctCount: 0, scores: [] };
  const scores: QuizScore[] = stamps.map((s) => {
    const correct = def.correct.includes(s.env.data.option);
    const sc: QuizScore = {
      key: s.key,
      name: s.env.name || PLAYER,
      option: s.env.data.option,
      correct,
      ms: s.env.data.ms,
      points: correct ? quizPoints(def, s.env.data.ms) : 0,
    };
    if (s.env.color) sc.color = s.env.color;
    return sc;
  });
  scores.sort((a, b) => b.points - a.points || a.ms - b.ms || byCodeUnit(a.key, b.key));
  return { ...base, counts, revealed: true, correctCount: scores.filter((s) => s.correct).length, scores };
}

/** Leaderboard standings over revealed quiz results of one session. */
export function standings(sessionId: string | null, quizzes: readonly unknown[]): LeaderboardResults {
  const valid: QuizResults[] = [];
  for (const q of quizzes) {
    const r = QuizResults.safeParse(q);
    if (r.success && r.data.revealed && sessionId !== null && r.data.sessionId === sessionId) valid.push(r.data);
  }
  // Oldest first, so the latest quiz's name and color win.
  valid.sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0));
  const players = new Map<string, { key: string; name: string; color?: string; points: number; correct: number; ms: number }>();
  for (const q of valid) {
    for (const s of q.scores) {
      const p = players.get(s.key) ?? { key: s.key, name: s.name, points: 0, correct: 0, ms: 0 };
      p.name = s.name;
      if (s.color) p.color = s.color;
      p.points += s.points;
      if (s.correct) {
        p.correct++;
        p.ms += s.ms;
      }
      players.set(s.key, p);
    }
  }
  const list = [...players.values()].sort(
    (a, b) => b.points - a.points || b.correct - a.correct || a.ms - b.ms || byCodeUnit(a.key, b.key),
  );
  const rows: LeaderboardRow[] = [];
  let rank = 1;
  for (let i = 0; i < list.length && i < MAX_LEADERBOARD_ROWS; i++) {
    const p = list[i]!;
    const prev = list[i - 1];
    if (prev && (prev.points !== p.points || prev.correct !== p.correct || prev.ms !== p.ms)) rank = i + 1;
    const row: LeaderboardRow = { rank, key: p.key, name: p.name, points: p.points, correct: p.correct, ms: p.ms };
    if (p.color) row.color = p.color;
    rows.push(row);
  }
  return { sessionId, quizzes: valid.length, players: list.length, rows };
}

/** One player's row (rank, points) in standings, or null. */
export const standingOf = (s: LeaderboardResults, key: string) => s.rows.find((r) => r.key === key) ?? null;

/** "2,410" */
export const formatScore = (n: number) => n.toLocaleString("en-US");

// ---------------------------------------------------------------------------
// Editor and MCP input
// ---------------------------------------------------------------------------

/**
 * Clean raw editor or MCP input into QuizDef input: cleanText on options, keep empty rows
 * (the editor shows them; quizReady reports them), cap at 6, drop bad correct positions,
 * clamp the time limit.
 */
export function cleanQuizDef(raw: Record<string, unknown>): Record<string, unknown> {
  const opts = Array.isArray(raw.options) ? raw.options.slice(0, MAX_QUIZ_OPTIONS) : [];
  const options = opts.map((o) => ({ text: cleanText(typeof o === "string" ? o : (o as { text?: unknown } | null)?.text, MAX_CHOICE_OPTION_TEXT) }));
  const correct = [...new Set(Array.isArray(raw.correct) ? raw.correct : [])]
    .filter((i): i is number => typeof i === "number" && Number.isInteger(i) && i >= 0 && i < options.length)
    .sort((a, b) => a - b);
  let timeLimitSec: number | null = DEFAULT_QUIZ_SECONDS;
  if (raw.timeLimitSec === null) timeLimitSec = null;
  else if (typeof raw.timeLimitSec === "number" && Number.isFinite(raw.timeLimitSec)) {
    timeLimitSec = clamp(Math.round(raw.timeLimitSec), MIN_QUIZ_SECONDS, MAX_QUIZ_SECONDS);
  }
  return {
    ...raw,
    kind: "quiz",
    title: cleanText(raw.title, MAX_ACTIVITY_TITLE),
    options,
    correct,
    timeLimitSec,
    anonymous: false,
    presenterCanAnswer: false,
  };
}

export const QuizInput = z.object({
  kind: z.literal("quiz"),
  title: z.string().min(1).max(MAX_ACTIVITY_TITLE * 2),
  options: z
    .array(z.union([z.string().max(MAX_CHOICE_OPTION_TEXT * 2), z.object({ text: z.string().max(MAX_CHOICE_OPTION_TEXT * 2) })]))
    .min(MIN_QUIZ_OPTIONS)
    .max(MAX_QUIZ_OPTIONS)
    .describe("2 to 6 answer texts"),
  correct: z.array(optionIndex).min(1).describe("0-based positions of the correct answers (at least 1, not all)"),
  timeLimitSec: z.number().int().min(MIN_QUIZ_SECONDS).max(MAX_QUIZ_SECONDS).nullable().optional().describe("Seconds to answer, 5 to 120 (default 30); null = no limit"),
  speedBonus: z.boolean().optional().describe("Faster correct answers score more (default true; needs a time limit)"),
  reveal: z.enum(["manual", "auto"]).optional().describe("manual (default): you reveal with the activity tool; auto: when answers lock"),
  hideResults: z.boolean().optional(),
});
export type QuizInput = z.infer<typeof QuizInput>;

export function quizFromInput(input: QuizInput): QuizDef {
  const raw = cleanQuizDef({ ...input, correct: input.correct });
  // Positions the caller gave must all be valid: cleanQuizDef drops bad ones silently.
  const bad = input.correct.some((i) => i >= input.options.length) || new Set(input.correct).size !== input.correct.length;
  const why = bad ? "correct must list distinct positions of existing answers" : quizReady(raw);
  if (why) throw new z.ZodError([{ code: "custom", path: ["def"], message: why, input }]);
  return QuizDef.parse(raw);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function quizExportRows(def: QuizDef, results: QuizResults): ExportRow[] {
  return def.options.map((o, i) => {
    const mark = results.revealed && def.correct.includes(i) ? " ✓" : "";
    return { text: `${quizLetter(i)}: ${cleanText(o.text, MAX_CHOICE_OPTION_TEXT)} · ${results.counts[i] ?? 0}${mark}`, color: mark ? "green" : undefined };
  });
}

export function quizCsvRows(def: QuizDef, results: QuizResults): string[][] {
  const head = ["name", "answer", "correct", "seconds", "points"];
  if (!results.revealed) {
    return [["answer", "count"], ...def.options.map((o, i) => [`${quizLetter(i)}: ${o.text}`, String(results.counts[i] ?? 0)])];
  }
  return [
    head,
    ...results.scores.map((s) => [
      cleanText(s.name, MAX_QUIZ_NAME),
      `${quizLetter(s.option)}: ${def.options[s.option]?.text ?? ""}`,
      s.correct ? "yes" : "no",
      (s.ms / 1000).toFixed(1),
      String(s.points),
    ]),
  ];
}

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

export const quizKind: ActivityKind<QuizDef, QuizAnswer, QuizResults> = {
  kind: "quiz",
  label: "Quiz",
  def: QuizDef,
  response: QuizAnswer,
  results: QuizResults,
  keys: "single",
  canChange: false,
  liveFields: ["title", "hideResults"],
  reservedKeys: [STAMP_SEGMENT],
  noControls: ["reopen"],
  defaults: () =>
    QuizDef.parse({
      kind: "quiz",
      title: "Your question",
      options: [{ text: "Answer 1" }, { text: "Answer 2" }, { text: "Answer 3" }, { text: "Answer 4" }],
      correct: [0],
    }),
  ready: quizReady,
  check: (def, data) => (data.option < def.options.length ? true : `option must be 0 to ${def.options.length - 1}`),
  toPublic: redactQuiz,
  stamp: (def, pub, input, arrival, now, sweep, seal) => stampQuiz(def, pub, input, arrival, now, sweep, seal),
  closeAfterMs: (def) => (def.timeLimitSec === null ? null : def.timeLimitSec * 1000 + QUIZ_GRACE_MS),
  revealOnClose: (def) => def.reveal === "auto",
  fillResponse(def, data, { openedAt, now }) {
    if (!data || typeof data !== "object" || Array.isArray(data) || "elapsedMs" in data) return data;
    // Not clamped to the limit: a late answer must stay late so it is never stamped.
    return { ...data, elapsedMs: Math.round(clamp(now - openedAt, 0, MAX_QUIZ_ELAPSED_MS)) };
  },
  aggregate: aggregateQuiz,
  exportRows: quizExportRows,
  csvRows: quizCsvRows,
  input: QuizInput,
  fromInput: (input: QuizInput) => quizFromInput(input),
  examples: {
    def: {
      kind: "quiz",
      title: "Which planet is the largest?",
      options: [{ text: "Mars" }, { text: "Jupiter" }, { text: "Venus" }],
      correct: [1],
      timeLimitSec: 20,
      speedBonus: true,
      reveal: "manual",
      anonymous: false,
      hideResults: false,
      presenterCanAnswer: false,
    },
    responses: [
      { option: 1, elapsedMs: 2000 },
      { option: 0, elapsedMs: 4000 },
      { option: 1, elapsedMs: 9000 },
    ],
  },
};

export const leaderboardKind: ActivityKind<LeaderboardDef, never, LeaderboardResults> = {
  kind: "leaderboard",
  label: "Leaderboard",
  def: LeaderboardDef,
  response: LeaderboardResponse,
  results: LeaderboardResults,
  keys: "single",
  canChange: false,
  liveFields: ["title", "hideResults"],
  noControls: ["reset", "hide"],
  defaults: () => LeaderboardDef.parse({ kind: "leaderboard", title: "Leaderboard" }),
  aggregate: (_def, _responses, ctx) => standings(ctx.sessionId, []),
  derive: (_def, ctx, peers) =>
    standings(
      ctx.sessionId,
      peers.filter((p) => p.def.kind === "quiz").map((p) => p.results),
    ),
  exportRows: (_def, results) =>
    results.rows.slice(0, LEADERBOARD_TOP).map((r) => ({ text: `${r.rank}. ${cleanText(r.name, MAX_QUIZ_NAME) || PLAYER} · ${formatScore(r.points)}`, value: r.points })),
  csvRows: (_def, results) => [
    ["rank", "name", "points", "correct"],
    ...results.rows.map((r) => [String(r.rank), cleanText(r.name, MAX_QUIZ_NAME), String(r.points), String(r.correct)]),
  ],
  input: z.object({ kind: z.literal("leaderboard"), title: z.string().max(MAX_ACTIVITY_TITLE * 2).optional() }),
  fromInput: (input: { title?: string }) => LeaderboardDef.parse({ kind: "leaderboard", title: cleanText(input.title, MAX_ACTIVITY_TITLE) || "Leaderboard" }),
  examples: {
    def: { kind: "leaderboard", title: "Leaderboard", anonymous: false, hideResults: false, presenterCanAnswer: false },
    responses: [],
  },
};

/** A stamp value read from the engage doc for the current revision, or null. */
export function readStampValue(v: unknown, revision: number): ResponseEnvelope<QuizStamp> | null {
  const env = ResponseEnvelope.safeParse(v);
  if (!env.success || env.data.rev !== revision) return null;
  const data = QuizStamp.safeParse(env.data.data);
  return data.success ? ({ ...env.data, data: data.data } as ResponseEnvelope<QuizStamp>) : null;
}

/** Feedback line after the reveal, for one player. */
export function quizFeedback(
  def: Pick<QuizDef, "options" | "correct">,
  o: { answered: boolean; stamped: { option: number } | null; points: number },
): { tone: "right" | "wrong" | "none"; text: string } {
  const names = def.correct.map((i) => def.options[i]?.text ?? "").filter(Boolean);
  const correctText =
    def.correct.length > 1 ? `Correct answers: ${def.correct.map(quizLetter).join(", ")}` : `Correct answer: ${names[0] ?? ""}`;
  if (o.stamped && def.correct.includes(o.stamped.option)) return { tone: "right", text: `Correct! +${formatScore(o.points)} points` };
  if (o.stamped) return { tone: "wrong", text: `Not quite. ${correctText}` };
  if (o.answered) return { tone: "none", text: `Your answer arrived after time ran out. ${correctText}` };
  return { tone: "none", text: `No answer. ${correctText}` };
}
