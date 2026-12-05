/**
 * Open-ended activity (kind "open", plan 03): short free-text answers, several per person,
 * optional likes, facilitator hide per answer.
 *
 * Engage doc keys (after `${activityId}|`):
 *   ${participantKey}|${itemId}  ResponseEnvelope { data: { text } }        one answer (core "multi" key)
 *   like|${participantKey}       ResponseEnvelope { data: { ids: [...] } }  that person's likes (whole list)
 *   mod|hide|${itemId}           { at }                                     facilitator hid this answer
 * Reset (revision bump) deletes every key; stale-rev likes are ignored too.
 *
 * Pure: no yjs import (the root schema barrel loads this file). Doc helpers take an EngageDoc.
 */
import { z } from "zod";
import { ColorNameSchema as Color } from "../colors";
import { randomId } from "../ids";
import { HEX, KEY, cleanText, time } from "../text";
import { MAX_PARTICIPANT_NAME, MAX_RESPONDENTS, MOD_SEGMENT } from "./constants";
import type { EngageDoc } from "./doc";
import type { ActivityKind, AggregateCtx, ExtraEntry, ResponseEntry } from "./registry";
import { CommonDef, ResponseEnvelope } from "./types";

z.config({ jitless: true });

export const MAX_OPEN_TEXT = 300; // code points per answer
export const DEFAULT_OPEN_PER_PERSON = 3;
export const MAX_OPEN_PER_PERSON = 10;
export const MAX_OPEN_ANSWERS = 1000; // answers read per activity (full aggregate)
export const MAX_OPEN_SNAPSHOT_ANSWERS = 100; // answers in the board snapshot
export const MAX_OPEN_SNAPSHOT_CHARS = 12_000; // code points of answer text in the board snapshot
export const MAX_OPEN_LIKES_PER_PERSON = 50;
/** First key segment of like lists. */
export const OPEN_LIKE_SEGMENT = "like";
/** Answers stamped later than closedAt + this are not counted (participant clocks may be off). */
export const OPEN_CLOSE_SKEW_MS = 5 * 60 * 1000;

const len = (s: string) => [...s].length;

/** Collapse whitespace (newlines too), strip control/bidi chars, cut to the cap. Use before every write. */
export const cleanAnswer = (v: unknown): string =>
  cleanText(typeof v === "string" ? v.replace(/\s+/g, " ") : "", MAX_OPEN_TEXT);

const answerText = z
  .string()
  .min(1)
  .max(MAX_OPEN_TEXT * 2) // UTF-16 guard before the code-point check
  .refine((s) => cleanAnswer(s) === s, "unclean or too long");
const itemId = z.string().regex(KEY);

export const OpenDef = CommonDef.extend({
  kind: z.literal("open"),
  maxPerPerson: z.number().int().min(1).max(MAX_OPEN_PER_PERSON).default(DEFAULT_OPEN_PER_PERSON),
  layout: z.enum(["grid", "flow"]).default("grid"),
  sort: z.enum(["newest", "top"]).default("newest"),
  likes: z.boolean().default(false),
  color: Color.default("yellow"),
});
export type OpenDef = z.infer<typeof OpenDef>;

/** One answer (`data` of an answer envelope). */
export const OpenResponse = z.object({ text: answerText });
export type OpenResponse = z.infer<typeof OpenResponse>;

/** `data` of a like-list envelope. */
export const OpenLikes = z.object({ ids: z.array(itemId).max(MAX_OPEN_LIKES_PER_PERSON) });

export const OpenAnswer = z.object({
  id: itemId,
  text: answerText,
  at: time,
  likes: z.number().int().min(0).max(MAX_RESPONDENTS),
  name: z.string().min(1).max(MAX_PARTICIPANT_NAME).optional(), // never set when def.anonymous
  color: z.string().regex(HEX).optional(), // never set when def.anonymous
  hidden: z.literal(true).optional(), // only in a full aggregate
});
export type OpenAnswer = z.infer<typeof OpenAnswer>;

export const OpenResults = z.object({
  total: z.number().int().min(0).max(MAX_OPEN_ANSWERS), // visible answers
  hidden: z.number().int().min(0).max(MAX_OPEN_ANSWERS), // hidden by a facilitator
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS), // people with a counted answer
  answers: z.array(OpenAnswer).max(MAX_OPEN_ANSWERS), // sorted; the board snapshot holds at most 100
  more: z.number().int().min(0).max(MAX_OPEN_ANSWERS), // visible answers not in `answers`
  masked: z.literal(true).optional(), // text withheld (results hidden from the audience)
});
export type OpenResults = z.infer<typeof OpenResults>;

export const defaults = (): OpenDef => OpenDef.parse({ kind: "open", title: "Your question" });

// ---------------------------------------------------------------------------
// Aggregation (pure)
// ---------------------------------------------------------------------------

interface Item {
  id: string;
  pkey: string;
  text: string;
  at: number;
  name?: string;
  color?: string;
  likes: number;
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const oldestFirst = (a: Item, b: Item) => a.at - b.at || byCodeUnit(a.id, b.id);

/** Hidden ids from `mod|hide|<id>` extras. */
export function hiddenIds(extra: readonly ExtraEntry[]): Set<string> {
  const out = new Set<string>();
  for (const e of extra) {
    const seg = e.key.split("|");
    if (seg.length === 3 && seg[0] === MOD_SEGMENT && seg[1] === "hide" && KEY.test(seg[2]!) && e.value != null) out.add(seg[2]!);
  }
  return out;
}

/** Like lists per participant from `like|<pkey>` extras, current revision only. */
function likeLists(extra: readonly ExtraEntry[], revision: number): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of extra) {
    const seg = e.key.split("|");
    if (seg.length !== 2 || seg[0] !== OPEN_LIKE_SEGMENT || !KEY.test(seg[1]!)) continue;
    const env = ResponseEnvelope.safeParse(e.value);
    if (!env.success || env.data.rev !== revision) continue;
    const d = OpenLikes.safeParse(env.data.data);
    if (d.success) out.set(seg[1]!, [...new Set(d.data.ids)]);
  }
  return out;
}

export function aggregate(def: OpenDef, entries: ResponseEntry<OpenResponse>[], ctx: AggregateCtx): OpenResults {
  const sorted = [...entries].sort((a, b) => byCodeUnit(a.key, b.key));
  const items = new Map<string, Item>();
  const late = ctx.state === "closed" && ctx.closedAt !== null ? ctx.closedAt + OPEN_CLOSE_SKEW_MS : Infinity;
  for (const { key, env } of sorted) {
    const seg = key.split("|");
    const pkey = seg[0]!;
    const id = seg[seg.length - 1]!;
    if (items.has(id) || env.at > late) continue; // duplicate id: first key wins
    const it: Item = { id, pkey, text: env.data.text, at: env.at, likes: 0 };
    if (!def.anonymous) {
      const name = cleanText(env.name, MAX_PARTICIPANT_NAME);
      if (name) it.name = name;
      if (env.color && HEX.test(env.color)) it.color = env.color;
    }
    items.set(id, it);
  }

  // 1. per person: the earliest maxPerPerson
  const perPerson = new Map<string, Item[]>();
  for (const it of items.values()) {
    const l = perPerson.get(it.pkey) ?? [];
    l.push(it);
    perPerson.set(it.pkey, l);
  }
  let kept: Item[] = [];
  for (const l of perPerson.values()) kept.push(...l.sort(oldestFirst).slice(0, def.maxPerPerson));
  // 2. total cap: the earliest MAX_OPEN_ANSWERS (respondent cap is applied by the core reader)
  kept = kept.sort(oldestFirst).slice(0, MAX_OPEN_ANSWERS);
  const byId = new Map(kept.map((it) => [it.id, it]));

  // 3. likes: once per person, not on own, unknown or hidden answers
  const hide = hiddenIds(ctx.extra);
  if (def.likes) {
    for (const [pkey, ids] of likeLists(ctx.extra, ctx.revision)) {
      for (const id of ids) {
        const a = byId.get(id);
        if (a && a.pkey !== pkey && !hide.has(id) && a.likes < MAX_RESPONDENTS) a.likes++;
      }
    }
  }

  // 4. counts and order
  const respondents = Math.min(MAX_RESPONDENTS, new Set(kept.map((it) => it.pkey)).size);
  const visible = kept.filter((it) => !hide.has(it.id));
  const hiddenN = kept.length - visible.length;
  const top = def.sort === "top" && def.likes;
  const order = (a: Item, b: Item) => (top ? b.likes - a.likes : 0) || b.at - a.at || byCodeUnit(a.id, b.id);
  const out = (it: Item, hidden: boolean): OpenAnswer => {
    const a: OpenAnswer = { id: it.id, text: it.text, at: it.at, likes: it.likes };
    if (it.name) a.name = it.name;
    if (it.color) a.color = it.color;
    if (hidden) a.hidden = true;
    return a;
  };
  const base = { total: visible.length, hidden: hiddenN, respondents };

  if (ctx.full) {
    const all = [...kept].sort(order).map((it) => out(it, hide.has(it.id)));
    return { ...base, answers: all, more: 0 };
  }
  if (ctx.hidden) return { ...base, answers: [], more: visible.length, masked: true };
  const answers: OpenAnswer[] = [];
  let chars = 0;
  for (const it of visible.sort(order)) {
    const n = len(it.text);
    if (answers.length >= MAX_OPEN_SNAPSHOT_ANSWERS || chars + n > MAX_OPEN_SNAPSHOT_CHARS) break;
    chars += n;
    answers.push(out(it, false));
  }
  return { ...base, answers, more: visible.length - answers.length };
}

/** Results with the answer text withheld. */
export const redact = (r: OpenResults): OpenResults => ({ ...r, answers: [], more: r.total, masked: true });

/** Sticky text for an answer: the text, plus "- Name" when named. */
export const answerStickyText = (a: Pick<OpenAnswer, "text" | "name">) => (a.name ? `${a.text}\n- ${a.name}` : a.text);

// ---------------------------------------------------------------------------
// Engage doc helpers (participants, facilitators, MCP). Throw with a user-facing message.
// ---------------------------------------------------------------------------

interface Live {
  def: OpenDef;
  revision: number;
  state: "open" | "closed";
  hideResults: boolean;
}

function live(engage: EngageDoc, id: string): Live {
  const pub = engage.activity(id);
  if (!pub) throw new Error("activity is not published");
  const d = OpenDef.safeParse(pub.def);
  if (!d.success) throw new Error("not an open-ended activity");
  return { def: d.data, revision: pub.revision, state: pub.state, hideResults: pub.hideResults };
}

export interface MyAnswer {
  id: string;
  text: string;
  at: number;
  /** Hidden by a facilitator (still counts against the limit). */
  hidden: boolean;
}

/** This participant's answers for the current revision, oldest first. */
export function openMine(engage: EngageDoc, id: string, pkey: string): MyAnswer[] {
  let hide: Set<string>;
  try {
    live(engage, id);
    hide = openHiddenSet(engage, id);
  } catch {
    return [];
  }
  const out: MyAnswer[] = [];
  for (const { key, env } of engage.myResponses(id, pkey)) {
    const seg = key.split("|");
    if (seg.length !== 2) continue;
    const d = OpenResponse.safeParse(env.data);
    if (d.success) out.push({ id: seg[1]!, text: d.data.text, at: env.at, hidden: hide.has(seg[1]!) });
  }
  return out.sort((a, b) => a.at - b.at || byCodeUnit(a.id, b.id));
}

/** Answer ids hidden by a facilitator. */
export function openHiddenSet(engage: EngageDoc, id: string): Set<string> {
  const prefix = `${id}|${MOD_SEGMENT}|hide|`;
  const out = new Set<string>();
  for (const k of engage.responses.keys()) {
    if (k.startsWith(prefix) && KEY.test(k.slice(prefix.length)) && engage.responses.get(k) != null) out.add(k.slice(prefix.length));
  }
  return out;
}

const norm = (s: string) => cleanAnswer(s).toLowerCase();

export interface SendResult {
  answerId: string;
  text: string;
  yourAnswers: number;
  remaining: number;
}

/** Add one answer. Throws when closed, empty, over the limit or a duplicate of one of mine. */
export function openSend(
  engage: EngageDoc,
  id: string,
  pkey: string,
  input: string,
  who?: { name?: string; color?: string },
  opts?: { now?: number; itemId?: string },
): SendResult {
  const l = live(engage, id);
  if (l.state !== "open") throw new Error("activity is not open");
  const text = cleanAnswer(input);
  if (!text) throw new Error("answer is empty");
  const mine = openMine(engage, id, pkey);
  if (mine.length >= l.def.maxPerPerson) throw new Error(`only ${l.def.maxPerPerson} answers per person`);
  if (mine.some((m) => norm(m.text) === norm(text))) throw new Error("you already sent that");
  const answerId = opts?.itemId ?? randomId();
  if (!KEY.test(answerId) || mine.some((m) => m.id === answerId)) throw new Error("bad answer id");
  engage.respond(id, pkey, { text }, who, { itemId: answerId, now: opts?.now });
  const n = mine.length + 1;
  return { answerId, text, yourAnswers: n, remaining: Math.max(0, l.def.maxPerPerson - n) };
}

/** Remove one of my answers while the activity is open. */
export function openRemove(engage: EngageDoc, id: string, pkey: string, answerId: string): void {
  const l = live(engage, id);
  if (l.state !== "open") throw new Error("activity is not open");
  const mine = openMine(engage, id, pkey).find((m) => m.id === answerId);
  if (!mine) throw new Error("that answer is not yours");
  if (mine.hidden) throw new Error("that answer was hidden by the host");
  engage.retract(id, pkey, answerId);
}

/** My current like list (current revision). */
export function openMyLikes(engage: EngageDoc, id: string, pkey: string): string[] {
  let rev: number;
  try {
    rev = live(engage, id).revision;
  } catch {
    return [];
  }
  const env = ResponseEnvelope.safeParse(engage.responses.get(`${id}|${OPEN_LIKE_SEGMENT}|${pkey}`));
  if (!env.success || env.data.rev !== rev) return [];
  const d = OpenLikes.safeParse(env.data.data);
  return d.success ? [...new Set(d.data.ids)] : [];
}

/** Like or unlike someone else's answer. */
export function openSetLike(engage: EngageDoc, id: string, pkey: string, answerId: string, on: boolean, now = Date.now()): string[] {
  const l = live(engage, id);
  if (!l.def.likes) throw new Error("likes are off for this activity");
  if (l.state !== "open") throw new Error("activity is not open");
  if (l.hideResults) throw new Error("answers are hidden");
  if (!KEY.test(pkey) || !KEY.test(answerId)) throw new Error("bad id");
  const cur = openMyLikes(engage, id, pkey);
  let next = cur.filter((x) => x !== answerId);
  if (on) {
    if (openMine(engage, id, pkey).some((m) => m.id === answerId)) throw new Error("you can't like your own answer");
    const target = engage.collect(id)?.responses.some((r) => r.key.split("|")[1] === answerId);
    if (!target || openHiddenSet(engage, id).has(answerId)) throw new Error("no such answer");
    if (cur.includes(answerId)) return cur;
    if (cur.length >= MAX_OPEN_LIKES_PER_PERSON) throw new Error(`You've used all ${MAX_OPEN_LIKES_PER_PERSON} likes.`);
    next = [...cur, answerId];
  } else if (next.length === cur.length) return cur;
  const env = { rev: l.revision, at: now, data: { ids: next } };
  engage.doc.transact(() => engage.responses.set(`${id}|${OPEN_LIKE_SEGMENT}|${pkey}`, env), engage.origin);
  return next;
}

/** Facilitator: hide or show one answer (works while open or closed). */
export function openSetHidden(engage: EngageDoc, id: string, answerId: string, hidden: boolean, def?: unknown, now = Date.now()) {
  engage.kindAction(id, { op: hidden ? "hide_answer" : "show_answer", answerId }, def, now);
}

/**
 * Full aggregate (every kept answer, hidden ones flagged) straight from the engage doc, for
 * the review panel, export, CSV and MCP. Not size-capped like the board snapshot. Null when
 * the activity is not published or not open-ended.
 */
export function openFull(engage: EngageDoc, id: string, boardDef?: unknown): OpenResults | null {
  const pub = engage.activity(id);
  if (!pub) return null;
  const bd = boardDef === undefined ? null : OpenDef.safeParse(boardDef);
  const pd = OpenDef.safeParse(pub.def);
  const def = bd?.success ? bd.data : pd.success ? pd.data : null;
  if (!def) return null;
  const c = engage.collect(id, { def });
  if (!c) return null;
  return aggregate(def, c.responses as ResponseEntry<OpenResponse>[], {
    revision: pub.revision,
    state: pub.state,
    closedAt: pub.closedAt,
    revealed: pub.revealed,
    sessionId: engage.session()?.id ?? null,
    extra: c.extra,
    hidden: pub.hideResults,
    full: true,
  });
}

// ---------------------------------------------------------------------------
// Kind
// ---------------------------------------------------------------------------

const KindOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("hide_answer"), answerId: itemId }),
  z.object({ op: z.literal("show_answer"), answerId: itemId }),
]);

/** MCP respond_activity input for this kind (`kind` is optional and ignored). */
export const OpenRespondInput = z.union([
  z.object({ kind: z.literal("open").optional(), text: z.string().min(1).max(MAX_OPEN_TEXT * 2) }).strict(),
  z.object({ kind: z.literal("open").optional(), remove: itemId }).strict(),
  z.object({ kind: z.literal("open").optional(), like: itemId, on: z.boolean().optional() }).strict(),
]);

export const openKind: ActivityKind<OpenDef, OpenResponse, OpenResults> = {
  kind: "open",
  label: "Open-ended",
  def: OpenDef,
  response: OpenResponse,
  results: OpenResults,
  keys: "multi",
  // The core reader keeps up to 10 per person (by key); aggregate keeps the earliest maxPerPerson.
  maxItems: () => MAX_OPEN_PER_PERSON,
  canChange: false,
  liveFields: ["title", "hideResults", "maxPerPerson", "layout", "sort", "likes", "color"],
  reservedKeys: [OPEN_LIKE_SEGMENT],
  refreshClosed: true,
  defaults,
  aggregate,
  exportRows: (def, r) => r.answers.filter((a) => !a.hidden).map((a) => ({ text: answerStickyText(a), color: def.color })),
  csvRows: (def, r) => [
    def.anonymous ? ["answer", "likes", "hidden", "time"] : ["answer", "name", "likes", "hidden", "time"],
    ...r.answers.map((a) => {
      const t = new Date(a.at).toISOString();
      const h = a.hidden ? "yes" : "no";
      return def.anonymous ? [a.text, String(a.likes), h, t] : [a.text, a.name ?? "", String(a.likes), h, t];
    }),
  ],
  kindAction: {
    schema: KindOp,
    apply(ctx, p) {
      const hide = p.op === "hide_answer";
      // Unknown ids are refused (a typo would otherwise succeed silently). Showing an orphan mark is allowed.
      const exists = !ctx.entries || ctx.entries().some((e) => e.key.split("|")[1] === p.answerId);
      if (!exists && (hide || ctx.getMod(`hide|${p.answerId}`) == null)) throw new Error("no such answer");
      ctx.setMod(`hide|${p.answerId}`, hide ? { at: ctx.now } : undefined);
    },
  },
  fullResults: openFull,
  // The bridge never writes more than MAX_OPEN_SNAPSHOT_ANSWERS; a bigger snapshot is a peer's (4.2).
  snapshotOk: (data) => {
    const a = (data as { answers?: unknown } | null)?.answers;
    return !Array.isArray(a) || a.length <= MAX_OPEN_SNAPSHOT_ANSWERS;
  },
  respondOp(engage, id, pkey, input, who, now, itemId) {
    const p = OpenRespondInput.parse(input);
    if ("text" in p) return { ...openSend(engage, id, pkey, p.text, who, { now, itemId }) };
    if ("remove" in p) {
      openRemove(engage, id, pkey, p.remove);
      return { removed: p.remove, yourAnswers: openMine(engage, id, pkey).length };
    }
    const likes = openSetLike(engage, id, pkey, p.like, p.on ?? true, now);
    return { liked: p.like, on: likes.includes(p.like), yourLikes: likes.length };
  },
  examples: {
    def: OpenDef.parse({ kind: "open", title: "What slowed us down this sprint?" }),
    responses: [{ text: "Too many meetings" }, { text: "Flaky tests" }, { text: "Unclear priorities" }],
  },
};
