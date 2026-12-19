/**
 * Live Q&A with upvotes (plan 09, kind `qa`). Pure; no yjs.
 *
 * Keys in the engage doc's `responses` map (after `${activityId}|`):
 *   ${participantKey}|${questionId}   { t: "q", text }      the asker (core multi-item response)
 *   up|${questionId}|${participantKey} { t: "up" }         the voter; deleting it removes the vote
 *   mod|q|${questionId}               { t: "mod", status, sig? }  a facilitator; deleting it restores the default
 *   mod|hl|current                    { t: "hl", id, sig? }       a facilitator ("now answering")
 * Every value is a ResponseEnvelope; entries of another revision are ignored.
 * Bridges (web host, MCP) sign `mod` entries with the stamp key (stampAuth.ts) and, when they
 * read, trust only signed ones: a participant can't approve, hide or highlight on the board.
 * Phones have no key and read every entry (display only).
 */
import { z } from "zod";
import { KEY, cleanText, time } from "../text";
import { byCodeUnit, parseEnvelope } from "./aggregate";
import { MAX_PARTICIPANT_NAME, MAX_RESPONDENTS } from "./constants";
import type { ActivityKind, AggregateCtx, ExportRow, ExtraEntry, KindActionCtx, ResponseEntry } from "./registry";
import { STAMP_SIG_RE, type StampSeal } from "./stampAuth";
import { CommonDef, type ResponseEnvelope } from "./types";

z.config({ jitless: true });

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const QA_MAX_TITLE = 120;
export const QA_MIN_LENGTH = 50; // lowest allowed def.maxLength
export const QA_MAX_TEXT = 300; // highest allowed def.maxLength; hard cap on any question text
export const QA_DEFAULT_LENGTH = 200;
export const QA_MAX_PER_PERSON = 10; // highest allowed def.maxPerPerson
export const QA_DEFAULT_PER_PERSON = 5;
/** Question entries read per participant, any status (core MAX_ITEMS_PER_PARTICIPANT). */
export const QA_MAX_ITEMS_PER_PERSON = 20;
export const QA_MAX_QUESTIONS = 300; // questions read per activity
export const QA_RESULT_LIVE = 30; // live rows in the board snapshot
export const QA_RESULT_ANSWERED = 20; // answered rows in the board snapshot
export const QA_MIN_ASK_INTERVAL_MS = 5_000; // client-side courtesy
/** Questions and votes stamped later than closedAt + this are not counted. */
export const QA_CLOSE_SKEW_MS = 10_000;
export const QA_UP = "up";
export const QA_CARD_W = 420;
export const QA_CARD_H = 520;
export const QA_CARD_MIN_W = 280;
export const QA_CARD_MIN_H = 320;

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const key = z.string().regex(KEY);
/** Question text: at most QA_MAX_TEXT code points (what cleanQuestion cuts to; an emoji is 2 UTF-16 units). */
const qaText = z
  .string()
  .min(1)
  .max(QA_MAX_TEXT * 2)
  .refine((s) => [...s].length <= QA_MAX_TEXT, { message: `at most ${QA_MAX_TEXT} characters` });

export const QaDef = CommonDef.extend({
  kind: z.literal("qa"),
  title: z.string().min(1).max(QA_MAX_TITLE),
  maxPerPerson: z.number().int().min(1).max(QA_MAX_PER_PERSON).default(QA_DEFAULT_PER_PERSON),
  maxLength: z.number().int().min(QA_MIN_LENGTH).max(QA_MAX_TEXT).default(QA_DEFAULT_LENGTH),
  moderation: z.boolean().default(false),
  upvotes: z.boolean().default(true),
  sort: z.enum(["top", "recent"]).default("top"),
});
export type QaDef = z.infer<typeof QaDef>;
export type QaSortMode = QaDef["sort"];

/** A participant's question (the core response schema for `qa`). */
export const QaQuestionData = z.object({ t: z.literal("q"), text: qaText });
export type QaQuestionData = z.infer<typeof QaQuestionData>;
export const QaVoteData = z.object({ t: z.literal("up") });
const sig = z.string().regex(STAMP_SIG_RE).optional();
export const QaModData = z.object({ t: z.literal("mod"), status: z.enum(["live", "answered", "hidden"]), sig });
export const QaHighlightData = z.object({ t: z.literal("hl"), id: key.nullable(), sig });
/** Every `data` shape a Q&A key may hold. Which one is allowed depends on the key. */
export const QaResponse = z.discriminatedUnion("t", [QaQuestionData, QaVoteData, QaModData, QaHighlightData]);
export type QaResponse = z.infer<typeof QaResponse>;

export const QaStatus = z.enum(["pending", "live", "answered", "hidden"]);
export type QaStatus = z.infer<typeof QaStatus>;

/** One question in the board snapshot. No participant key, no color. */
export const QaRow = z.object({
  id: key,
  text: qaText,
  votes: z.number().int().min(0).max(MAX_RESPONDENTS),
  at: time,
  name: z.string().min(1).max(64).optional(),
  answeredAt: time.optional(),
});
export type QaRow = z.infer<typeof QaRow>;

const count = z.number().int().min(0).max(QA_MAX_QUESTIONS);
export const QaResults = z.object({
  counts: z.object({
    total: count,
    pending: count,
    live: count,
    answered: count,
    hidden: count,
    people: z.number().int().min(0).max(MAX_RESPONDENTS * 2),
    votes: z.number().int().min(0),
  }),
  current: QaRow.nullable(),
  live: z.array(QaRow).max(QA_RESULT_LIVE),
  answered: z.array(QaRow).max(QA_RESULT_ANSWERED),
});
export type QaResults = z.infer<typeof QaResults>;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface QaQuestion {
  id: string;
  /** Asker's participant key. Never leaves the engage doc (not in snapshots or MCP output). */
  author: string;
  text: string;
  at: number;
  name?: string;
  color?: string;
  status: QaStatus;
  /** env.at of the status entry. */
  statusAt: number | null;
  votes: number;
}
export interface QaState {
  /** Accepted questions, any status, unsorted. */
  questions: QaQuestion[];
  /** questionId -> voters that count. */
  votersOf: Map<string, Set<string>>;
  /** Highlighted question id, only when that question is live. */
  current: string | null;
  /** Distinct askers of accepted questions and counted voters. */
  people: number;
}

/** Question text: whitespace runs (newlines, tabs) become one space, then cleanText. */
export const cleanQuestion = (v: unknown, max: number): string =>
  cleanText(typeof v === "string" ? v.replace(/\s+/g, " ") : "", max);

/** Total order: top = votes, then older first; recent = newest first. Ties by id. */
export function qaSort(a: QaQuestion | QaRow, b: QaQuestion | QaRow, sort: QaSortMode): number {
  const byId = byCodeUnit(a.id, b.id);
  if (sort === "top" && a.votes !== b.votes) return b.votes - a.votes;
  if (sort === "top") return a.at - b.at || byId;
  return b.at - a.at || byId;
}

/** Answered order: most recently answered first, then by id. */
const byAnswered = (a: QaQuestion, b: QaQuestion) => (b.statusAt ?? 0) - (a.statusAt ?? 0) || byCodeUnit(a.id, b.id);

interface ReadOpts {
  revision: number;
  closedAt?: number | null;
  /** Bridges: trust only `mod` entries signed with this seal. Phones read all (no key). */
  seal?: StampSeal;
}

/** What a `mod` entry's signature covers (the seal adds session and activity). */
export const qaModParts = (suffix: string, rev: number, at: number, value: string | null) => ["mod", suffix, rev, at, value ?? ""];

/** Envelope with this revision, or null. */
function envOf(v: unknown, revision: number): ResponseEnvelope | null {
  const e = parseEnvelope(v);
  return e && e.rev === revision ? e : null;
}

/** Same verdict as `QaVoteData.safeParse(d).success`, without zod (there can be ~10k votes per read). */
const isVote = (d: unknown) => typeof d === "object" && d !== null && !Array.isArray(d) && (d as { t?: unknown }).t === QA_UP;

/**
 * Full Q&A state from the core reader's output. `responses` are the question entries
 * (`${participantKey}|${questionId}`, already revision-filtered and capped by core);
 * `extra` holds `up|...` and `mod|...` entries (raw, validated here).
 */
export function qaCollect(def: QaDef, responses: readonly ResponseEntry[], extra: readonly ExtraEntry[], opts: ReadOpts): QaState {
  const late = (at: number) => opts.closedAt != null && at > opts.closedAt + QA_CLOSE_SKEW_MS;
  const signed = (suffix: string, env: ResponseEnvelope, value: string | null, sig: unknown) =>
    !opts.seal || opts.seal.verify(qaModParts(suffix, env.rev, env.at, value), sig);
  // 1. split by key shape
  const raw: QaQuestion[] = [];
  for (const { key: k, env } of responses) {
    const parts = k.split("|");
    if (parts.length !== 2 || !KEY.test(parts[0]!) || !KEY.test(parts[1]!)) continue;
    if (env.rev !== opts.revision || late(env.at)) continue;
    const d = QaQuestionData.safeParse(env.data);
    if (!d.success) continue;
    const text = cleanQuestion(d.data.text, def.maxLength);
    if (!text) continue;
    const q: QaQuestion = { id: parts[1]!, author: parts[0]!, text, at: env.at, status: "live", statusAt: null, votes: 0 };
    if (!def.anonymous) {
      const name = cleanText(env.name, MAX_PARTICIPANT_NAME);
      if (name) q.name = name;
      if (env.color) q.color = env.color;
    }
    raw.push(q);
  }
  const rawUp: Array<{ qid: string; voter: string }> = [];
  const status = new Map<string, { status: Exclude<QaStatus, "pending">; at: number }>();
  let hl: string | null = null;
  for (const { key: k, value } of extra) {
    const parts = k.split("|");
    const env = envOf(value, opts.revision);
    if (!env) continue;
    if (parts.length === 3 && parts[0] === QA_UP && KEY.test(parts[1]!) && KEY.test(parts[2]!)) {
      if (late(env.at) || !isVote(env.data)) continue;
      rawUp.push({ qid: parts[1]!, voter: parts[2]! });
    } else if (parts.length === 3 && parts[0] === "mod" && parts[1] === "q" && KEY.test(parts[2]!)) {
      const d = QaModData.safeParse(env.data);
      if (d.success && signed(qaKeys.status(parts[2]!), env, d.data.status, d.data.sig)) status.set(parts[2]!, { status: d.data.status, at: env.at });
    } else if (k === "mod|hl|current") {
      const d = QaHighlightData.safeParse(env.data);
      if (d.success && signed(qaKeys.highlight, env, d.data.id, d.data.sig)) hl = d.data.id;
    }
  }

  // 2. duplicate question ids across authors: keep the smallest "author|id" key
  raw.sort((a, b) => byCodeUnit(a.id, b.id) || byCodeUnit(a.author, b.author));
  const unique = raw.filter((q, i) => i === 0 || raw[i - 1]!.id !== q.id);

  // 3. respondent cap on askers is applied by the core reader.
  // 4. per participant: (at, id) order; at most QA_MAX_ITEMS_PER_PERSON; open ones capped at maxPerPerson
  const byAuthor = new Map<string, QaQuestion[]>();
  for (const q of unique) {
    const l = byAuthor.get(q.author);
    if (l) l.push(q);
    else byAuthor.set(q.author, [q]);
  }
  const defaultStatus: QaStatus = def.moderation ? "pending" : "live";
  const accepted: QaQuestion[] = [];
  for (const list of byAuthor.values()) {
    list.sort((a, b) => a.at - b.at || byCodeUnit(a.id, b.id));
    let open = 0;
    for (const q of list.slice(0, QA_MAX_ITEMS_PER_PERSON)) {
      const st = status.get(q.id);
      q.status = st?.status ?? defaultStatus;
      q.statusAt = st?.at ?? null;
      if (q.status === "answered") accepted.push(q);
      else if (open < def.maxPerPerson) {
        accepted.push(q);
        open++;
      }
    }
  }

  // 5. total cap
  accepted.sort((a, b) => a.at - b.at || byCodeUnit(a.id, b.id));
  const questions = accepted.slice(0, QA_MAX_QUESTIONS);
  const byId = new Map(questions.map((q) => [q.id, q]));

  // 6. votes (live and answered only; never on one's own question); voters capped like respondents
  const votersOf = new Map<string, Set<string>>();
  const voters = new Set<string>();
  if (def.upvotes) {
    for (const { qid, voter } of rawUp) {
      const q = byId.get(qid);
      if (!q || q.author === voter || (q.status !== "live" && q.status !== "answered")) continue;
      if (!voters.has(voter)) {
        if (voters.size >= MAX_RESPONDENTS) continue;
        voters.add(voter);
      }
      let s = votersOf.get(qid);
      if (!s) votersOf.set(qid, (s = new Set()));
      s.add(voter);
    }
    for (const [qid, s] of votersOf) byId.get(qid)!.votes = Math.min(s.size, MAX_RESPONDENTS);
  }

  // 7. current
  const cur = hl === null ? undefined : byId.get(hl);
  const current = cur && cur.status === "live" ? cur.id : null;

  // 8. people
  const people = new Set<string>(voters);
  for (const q of questions) people.add(q.author);
  return { questions, votersOf, current, people: Math.min(people.size, MAX_RESPONDENTS * 2) };
}

/** Questions with one status, in display order (live: def.sort; answered: newest answered first). */
export function qaList(state: QaState, status: QaStatus, sort: QaSortMode): QaQuestion[] {
  const l = state.questions.filter((q) => q.status === status);
  return status === "answered" ? l.sort(byAnswered) : l.sort((a, b) => qaSort(a, b, status === "pending" ? "recent" : sort));
}

/** The question "Next question" shows: first live one in sort order that is not current. */
export function qaNextId(state: QaState, sort: QaSortMode): string | null {
  return qaList(state, "live", sort).find((q) => q.id !== state.current)?.id ?? null;
}

function row(q: QaQuestion): QaRow {
  const r: QaRow = { id: q.id, text: q.text, votes: q.votes, at: q.at };
  if (q.name) r.name = q.name;
  if (q.status === "answered" && q.statusAt !== null) r.answeredAt = q.statusAt;
  return r;
}

/** Board snapshot from the full state. Pending and hidden text never goes in. */
export function qaResults(def: QaDef, s: QaState): QaResults {
  const n = (st: QaStatus) => s.questions.filter((q) => q.status === st).length;
  const live = qaList(s, "live", def.sort);
  const answered = qaList(s, "answered", def.sort);
  const cur = s.current ? s.questions.find((q) => q.id === s.current) : undefined;
  return {
    counts: {
      total: s.questions.length,
      pending: n("pending"),
      live: live.length,
      answered: answered.length,
      hidden: n("hidden"),
      people: s.people,
      votes: [...live, ...answered].reduce((t, q) => t + q.votes, 0),
    },
    current: cur ? row(cur) : null,
    live: live.slice(0, QA_RESULT_LIVE).map(row),
    answered: answered.slice(0, QA_RESULT_ANSWERED).map(row),
  };
}

// ---------------------------------------------------------------------------
// Asking rules (join page, panel, MCP)
// ---------------------------------------------------------------------------

export type QaAskCheck = "ok" | "closed" | "empty" | "duplicate" | "limit" | "full" | "wait";

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

/** Open (not answered, not withdrawn) questions of one participant. */
export const qaOpenOf = (s: QaState, pk: string) => s.questions.filter((q) => q.author === pk && q.status !== "answered");

/**
 * Can this participant ask `text` now? `lastAskAt` is this device's last send (courtesy
 * wait, QA_MIN_ASK_INTERVAL_MS). `allItems` counts every entry the participant has.
 */
export function canAsk(
  def: QaDef,
  s: QaState,
  o: { open: boolean; participantKey: string; text: string; now?: number; lastAskAt?: number | null; allItems?: number },
): QaAskCheck {
  if (!o.open) return "closed";
  const text = cleanQuestion(o.text, def.maxLength);
  if (!text) return "empty";
  const mine = qaOpenOf(s, o.participantKey);
  if (mine.some((q) => norm(q.text) === norm(text))) return "duplicate";
  if (mine.length >= def.maxPerPerson || (o.allItems ?? 0) >= QA_MAX_ITEMS_PER_PERSON) return "limit";
  if (s.questions.length >= QA_MAX_QUESTIONS) return "full";
  if (o.lastAskAt != null && (o.now ?? Date.now()) - o.lastAskAt < QA_MIN_ASK_INTERVAL_MS) return "wait";
  return "ok";
}

export const QA_ASK_COPY: Record<Exclude<QaAskCheck, "ok" | "empty">, (def: QaDef) => string> = {
  closed: () => "The Q&A is closed.",
  duplicate: () => "You already asked this.",
  limit: (d) => `You've reached the limit of ${d.maxPerPerson} questions. Answered ones free a slot.`,
  full: () => "This Q&A is full. You can still upvote.",
  wait: () => "Wait a moment…",
};

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

export const qaKeys = {
  question: (activityId: string, pk: string, qid: string) => `${activityId}|${pk}|${qid}`,
  vote: (activityId: string, qid: string, pk: string) => `${activityId}|${QA_UP}|${qid}|${pk}`,
  /** setMod suffixes */
  status: (qid: string) => `q|${qid}`,
  highlight: "hl|current",
} as const;

// ---------------------------------------------------------------------------
// Facilitator ops (kindAction; MCP `activity` action `kind_op`)
// ---------------------------------------------------------------------------

const qid = z.string().regex(KEY);
export const QaOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("approve"), questionId: qid }),
  z.object({ op: z.literal("hide"), questionId: qid }),
  z.object({ op: z.literal("answer"), questionId: qid }),
  z.object({ op: z.literal("restore"), questionId: qid }),
  z.object({ op: z.literal("highlight"), questionId: qid }),
  z.object({ op: z.literal("clear_highlight") }),
  z.object({ op: z.literal("next") }),
  /** Mark the highlighted one (or questionId) answered and show the next. */
  z.object({ op: z.literal("answer_next"), questionId: qid.optional() }),
  /** Before turning moderation on while open: keep every currently live question live. */
  z.object({ op: z.literal("stamp_live") }),
]);
export type QaOp = z.infer<typeof QaOp>;
export const QA_OPS = ["approve", "hide", "answer", "restore", "highlight", "clear_highlight", "next", "answer_next", "stamp_live"] as const;

function applyOp(ctx: KindActionCtx<QaDef>, p: QaOp) {
  const c = ctx.collect();
  // Same view as the snapshot and the panel (late entries after Stop don't count).
  const s = qaCollect(ctx.def, c.responses, c.extra, { revision: ctx.revision, closedAt: ctx.closedAt, seal: ctx.seal });
  // Signed when the caller is a bridge (has the board's stamp key).
  const env = (suffix: string, data: Record<string, unknown>, value: string | null) => {
    const sig = ctx.seal?.sign(qaModParts(suffix, ctx.revision, ctx.now, value));
    return { rev: ctx.revision, at: ctx.now, data: sig ? { ...data, sig } : data };
  };
  const q = (id: string) => {
    const f = s.questions.find((x) => x.id === id);
    if (!f) throw new Error("unknown question");
    return f;
  };
  const setStatus = (id: string, status: "live" | "answered" | "hidden") =>
    ctx.setMod(qaKeys.status(id), env(qaKeys.status(id), { t: "mod", status }, status));
  const setHl = (id: string | null) => ctx.setMod(qaKeys.highlight, env(qaKeys.highlight, { t: "hl", id }, id));
  switch (p.op) {
    case "approve":
    case "restore":
      q(p.questionId);
      setStatus(p.questionId, "live");
      return;
    case "hide":
    case "answer":
      q(p.questionId);
      setStatus(p.questionId, p.op === "hide" ? "hidden" : "answered");
      if (s.current === p.questionId) setHl(null);
      return;
    case "highlight":
      if (q(p.questionId).status !== "live") throw new Error("only live questions can be shown");
      setHl(p.questionId);
      return;
    case "clear_highlight":
      setHl(null);
      return;
    case "next": {
      const n = qaNextId(s, ctx.def.sort);
      if (!n) throw new Error("no live question to show");
      setHl(n);
      return;
    }
    case "answer_next": {
      const id = p.questionId ?? s.current;
      if (!id) throw new Error("no question is being shown");
      const a = q(id);
      if (a.status !== "live") throw new Error("only live questions can be answered and moved on");
      setStatus(id, "answered");
      a.status = "answered";
      const rest: QaState = { ...s, current: id };
      const n = qaNextId(rest, ctx.def.sort);
      setHl(n);
      return;
    }
    case "stamp_live":
      // statusAt null: no (trusted) status entry yet.
      for (const x of s.questions) if (x.status === "live" && x.statusAt === null) setStatus(x.id, "live");
      return;
  }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** Current first, then live, then answered. Names are not exported to stickies. */
export function qaExportRows(def: QaDef, r: QaResults): ExportRow[] {
  const text = (x: QaRow) => (def.upvotes && x.votes > 0 ? `${x.text} (▲ ${x.votes})` : x.text);
  const out: ExportRow[] = [];
  if (r.current) out.push({ text: text(r.current), color: "orange" });
  for (const x of r.live) if (x.id !== r.current?.id) out.push({ text: text(x), color: "yellow" });
  for (const x of r.answered) out.push({ text: text(x), color: "light-green" });
  return out;
}

const iso = (t: number | undefined) => (t === undefined ? "" : new Date(t).toISOString());

export function qaCsvRows(_def: QaDef, r: QaResults): string[][] {
  const out: string[][] = [["status", "votes", "question", "name", "asked_at"]];
  const add = (st: string, x: QaRow) => out.push([st, String(x.votes), x.text, x.name ?? "", iso(x.at)]);
  if (r.current) add("now answering", r.current);
  for (const x of r.live) if (x.id !== r.current?.id) add("live", x);
  for (const x of r.answered) add("answered", x);
  return out;
}

// ---------------------------------------------------------------------------
// Registry entry
// ---------------------------------------------------------------------------

export const qaKind: ActivityKind<QaDef, QaQuestionData, QaResults> = {
  kind: "qa",
  label: "Q&A",
  def: QaDef,
  response: QaQuestionData,
  results: QaResults,
  keys: "multi",
  maxItems: () => QA_MAX_ITEMS_PER_PERSON,
  canChange: false,
  liveFields: ["title", "moderation", "upvotes", "sort", "maxPerPerson", "hideResults", "presenterCanAnswer"],
  defaults: () => QaDef.parse({ kind: "qa", title: "Questions?" }),
  aggregate: (def, responses, ctx: AggregateCtx) =>
    qaResults(def, qaCollect(def, responses, ctx.extra, { revision: ctx.revision, closedAt: ctx.closedAt, seal: ctx.seal })),
  exportRows: qaExportRows,
  csvRows: qaCsvRows,
  check: (def, data) => (cleanQuestion(data.text, def.maxLength) ? true : "question is empty"),
  kindAction: { schema: QaOp, apply: applyOp },
  background: () => true,
  reservedKeys: [QA_UP],
  size: { w: QA_CARD_W, h: QA_CARD_H },
  examples: {
    def: {
      kind: "qa", title: "Questions?", anonymous: true, hideResults: false, presenterCanAnswer: false,
      maxPerPerson: 5, maxLength: 200, moderation: false, upvotes: true, sort: "top",
    },
    responses: [{ t: "q", text: "When do we ship?" }, { t: "q", text: "Who owns the roadmap?" }],
  },
};
