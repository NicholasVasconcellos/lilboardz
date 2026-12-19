/**
 * Collaboration session state shared by the web app and the MCP server:
 * timer, voting, polls, presentation, chat and reactions.
 *
 * Y.Doc layout (next to the records map, outside the undo scope):
 *   doc.getMap(COLLAB_MAP)       -> { timer: Timer|null, presentation: Presentation|null, vote: Vote|null, poll: Poll|null,
 *                                     engage: EngageLink|null, ... }
 *                                   (whole JSON values, last writer wins)
 *   doc.getMap(BALLOTS_MAP)      -> `${voteId}|${voterKey}` -> shape ids, and
 *                                   `${pollId}|${voterKey}` -> option index (each voter writes only their keys)
 *   doc.getArray(CHAT_ARRAY)     -> ChatMessage (capped, oldest trimmed)
 *   doc.getArray(REACTIONS_ARRAY)-> Reaction (capped; clients animate newly added items)
 *
 * Everything read from the doc is untrusted: always go through the `read*` helpers.
 * Import from "@open-board/schema/collab" (keeps yjs out of the main schema entry).
 */
import * as Y from "yjs";
import { z } from "zod";
import { randomId } from "./ids";
import { ShapeIdRef, isShapeIdRef } from "./comments";
import { Author, KEY, cleanText, time } from "./text";
import { countPicks } from "./tally";
import { EngageLink } from "./engage/types";

export { Author, cleanText } from "./text";

z.config({ jitless: true });

export const COLLAB_MAP = "collab";
export const BALLOTS_MAP = "ballots";
export const CHAT_ARRAY = "chat";
export const REACTIONS_ARRAY = "reactions";

export const MAX_CHAT_TEXT = 1000;
/** Messages kept on the board. Older ones are trimmed when a new one is sent. */
export const MAX_CHAT = 200;
export const MAX_REACTIONS = 30;
export const MAX_TIMER_MS = 24 * 60 * 60 * 1000;
/** Clock skew allowed between peers when checking a running timer's end. */
export const TIMER_SKEW_MS = 5 * 60 * 1000;
export const MAX_VOTES_PER_PERSON = 20;
export const MAX_VOTE_TITLE = 120;
export const MAX_NOTE_TEXT = 10_000;
export const MAX_POLL_QUESTION = 200;
export const MAX_POLL_OPTION = 80;
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 8;
export const MIN_POLL_MS = 60_000;
export const MAX_POLL_MS = 7 * 24 * 60 * 60 * 1000;

/** Fixed set: remote reactions outside it are ignored. */
export const REACTION_EMOJIS = ["👍", "❤️", "🔥", "🤯", "🎉", "👋"] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];
/** The "celebrate" reaction: clients also throw confetti. */
export const CELEBRATE: ReactionEmoji = "🎉";

export const Timer = z.object({
  id: z.string().regex(KEY),
  durationMs: z.number().int().min(1000).max(MAX_TIMER_MS),
  /** Wall-clock end while running; null while paused. */
  endsAt: time.nullable(),
  /** Time left while paused; null while running. */
  remainingMs: z.number().int().min(0).max(MAX_TIMER_MS).nullable(),
  by: Author,
});
export type Timer = z.infer<typeof Timer>;

export const Presentation = z.object({
  id: z.string().regex(KEY),
  by: Author,
  /** Frame on screen, or null for the whole board. */
  frameId: ShapeIdRef.nullable(),
  startedAt: time,
});
export type Presentation = z.infer<typeof Presentation>;

export const Vote = z.object({
  id: z.string().regex(KEY),
  title: z.string().max(MAX_VOTE_TITLE),
  votesPerPerson: z.number().int().min(1).max(MAX_VOTES_PER_PERSON),
  status: z.enum(["open", "closed"]),
  by: Author,
  createdAt: time,
});
export type Vote = z.infer<typeof Vote>;

/**
 * Single-choice poll with written options. Runs on its own, next to any dot vote.
 * It ends by itself at `endsAt` (or early at `closedAt`); results stay until cleared.
 * Peers' clocks differ, so a skewed peer may still cast a ballot just after the end:
 * a courtesy limit, like the timer.
 */
export const Poll = z.object({
  id: z.string().regex(KEY),
  question: z.string().min(1).max(MAX_POLL_QUESTION),
  options: z.array(z.string().min(1).max(MAX_POLL_OPTION)).min(MIN_POLL_OPTIONS).max(MAX_POLL_OPTIONS),
  endsAt: time,
  closedAt: time.nullable(),
  by: Author,
  createdAt: time,
});
export type Poll = z.infer<typeof Poll>;

export const ChatMessage = z.object({
  id: z.string().regex(KEY),
  by: Author,
  text: z.string().min(1).max(MAX_CHAT_TEXT),
  at: time,
});
export type ChatMessage = z.infer<typeof ChatMessage>;

export const Reaction = z.object({
  id: z.string().regex(KEY),
  by: Author,
  emoji: z.enum(REACTION_EMOJIS),
  at: time,
});
export type Reaction = z.infer<typeof Reaction>;

/**
 * Private mode: while on, shapes created get meta.private = { session, key }, and
 * other people's private shapes are hidden until someone reveals (ends the session).
 * Hiding is a courtesy, not secrecy: the shapes are in the shared doc all along.
 */
export const PrivateMode = z.object({
  id: z.string().regex(KEY),
  by: Author,
  startedAt: time,
});
export type PrivateMode = z.infer<typeof PrivateMode>;
export const PRIVATE_META_KEY = "private";
export const PrivateTag = z.object({ session: z.string().regex(KEY), key: z.string().regex(KEY) });
export type PrivateTag = z.infer<typeof PrivateTag>;

/** True when a shape with this meta should be hidden from `viewerKey`. */
export function isHiddenPrivate(meta: unknown, mode: PrivateMode | null, viewerKey: string): boolean {
  if (!mode || !meta || typeof meta !== "object") return false;
  const tag = PrivateTag.safeParse((meta as Record<string, unknown>)[PRIVATE_META_KEY]);
  return tag.success && tag.data.session === mode.id && tag.data.key !== viewerKey;
}

/** Shared board note: one plain string, last writer wins. */
export const BoardNote = z.object({
  text: z.string().max(MAX_NOTE_TEXT),
  by: Author,
  at: time,
});
export type BoardNote = z.infer<typeof BoardNote>;

const parse = <T>(s: z.ZodType<T>, v: unknown): T | null => {
  const r = s.safeParse(v);
  return r.success ? r.data : null;
};

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** True while a poll takes ballots: not closed early and not past its end. */
export function pollOpen(p: Poll, now = Date.now()): boolean {
  return p.closedAt === null && now < p.endsAt;
}

/** Time left on a timer at `now` (0 when done). */
export function timerRemaining(t: Timer, now = Date.now()): number {
  if (t.endsAt === null) return t.remainingMs ?? 0;
  return Math.max(0, t.endsAt - now);
}

export interface FrameBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Slide order for presenting: reading order. Frames whose vertical centers fall
 * inside the same row (overlapping the row's first frame) go left to right.
 */
export function frameOrder(frames: readonly FrameBox[]): string[] {
  const byTop = [...frames].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: FrameBox[][] = [];
  for (const f of byTop) {
    const row = rows[rows.length - 1];
    const head = row?.[0];
    if (row && head && f.y + f.h / 2 >= head.y && f.y + f.h / 2 <= head.y + head.h) row.push(f);
    else rows.push([f]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x || a.y - b.y).map((f) => f.id));
}

export interface TallyRow {
  shapeId: string;
  votes: number;
}

/** Votes per shape, most first. `exists` drops shapes deleted since. */
export function tally(ballots: Iterable<readonly string[]>, exists: (id: string) => boolean = () => true): TallyRow[] {
  const counts = new Map<string, number>();
  for (const b of ballots) for (const id of b) if (exists(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([shapeId, votes]) => ({ shapeId, votes })).sort((a, b) => b.votes - a.votes || (a.shapeId < b.shapeId ? -1 : 1));
}

// ---------------------------------------------------------------------------
// Doc access
// ---------------------------------------------------------------------------

export interface CollabState {
  timer: Timer | null;
  presentation: Presentation | null;
  vote: Vote | null;
  poll: Poll | null;
  privateMode: PrivateMode | null;
  note: BoardNote | null;
  /** Live engage session link (audience activities), or null. */
  engage: EngageLink | null;
}

/**
 * Read and write the session state of one board doc. Writes run in a
 * transaction with `origin`. Cheap to construct; holds no state of its own.
 */
export class CollabDoc {
  readonly map: Y.Map<unknown>;
  readonly ballots: Y.Map<unknown>;
  readonly chat: Y.Array<unknown>;
  readonly reactions: Y.Array<unknown>;

  constructor(readonly doc: Y.Doc, readonly origin: unknown = null) {
    this.map = doc.getMap(COLLAB_MAP);
    this.ballots = doc.getMap(BALLOTS_MAP);
    this.chat = doc.getArray(CHAT_ARRAY);
    this.reactions = doc.getArray(REACTIONS_ARRAY);
  }

  private tx(fn: () => void) {
    this.doc.transact(fn, this.origin);
  }

  /** Calls `l` on any change to timer, vote, poll, presentation, ballots or chat (not reactions). */
  subscribe(l: () => void): () => void {
    const on = () => l();
    this.map.observe(on);
    this.ballots.observe(on);
    this.chat.observe(on);
    return () => {
      this.map.unobserve(on);
      this.ballots.unobserve(on);
      this.chat.unobserve(on);
    };
  }

  /** Calls `l` with each valid reaction added after subscribing (local or remote). */
  onReaction(l: (r: Reaction) => void): () => void {
    const on = (e: Y.YArrayEvent<unknown>) => {
      for (const d of e.changes.delta) {
        if (!Array.isArray(d.insert)) continue;
        for (const v of d.insert) {
          const r = parse(Reaction, v);
          if (r) l(r);
        }
      }
    };
    this.reactions.observe(on);
    return () => this.reactions.unobserve(on);
  }

  state(now = Date.now()): CollabState {
    return {
      timer: this.timer(now),
      presentation: this.presentation(),
      vote: this.vote(),
      poll: this.poll(now),
      privateMode: this.privateMode(),
      note: this.note(),
      engage: this.engage(),
    };
  }

  // ---- private mode ----
  privateMode(): PrivateMode | null {
    return parse(PrivateMode, this.map.get("privateMode"));
  }
  startPrivateMode(by: Author, now = Date.now()): PrivateMode {
    const cur = this.privateMode();
    if (cur) return cur;
    const m = PrivateMode.parse({ id: randomId(), by, startedAt: now });
    this.tx(() => this.map.set("privateMode", m));
    return m;
  }
  /** End private mode: everyone's hidden shapes show. */
  revealPrivate() {
    this.tx(() => this.map.set("privateMode", null));
  }

  // ---- engage session link ----
  /** The board's live engage session link, or null. Malformed values read as null. */
  engage(): EngageLink | null {
    return parse(EngageLink, this.map.get("engage"));
  }
  setEngage(link: EngageLink): EngageLink {
    const l = EngageLink.parse(link);
    this.tx(() => this.map.set("engage", l));
    return l;
  }
  clearEngage() {
    this.tx(() => this.map.set("engage", null));
  }

  // ---- note ----
  note(): BoardNote | null {
    return parse(BoardNote, this.map.get("note"));
  }
  setNote(text: string, by: Author, now = Date.now()): BoardNote {
    const clean = typeof text === "string" ? text.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "") : "";
    const n = BoardNote.parse({ text: [...clean].slice(0, MAX_NOTE_TEXT).join(""), by, at: now });
    this.tx(() => this.map.set("note", n));
    return n;
  }

  // ---- timer ----
  /** The timer, or null. A running timer ending further out than MAX_TIMER_MS (plus skew) is ignored. */
  timer(now = Date.now()): Timer | null {
    const t = parse(Timer, this.map.get("timer"));
    if (t && t.endsAt !== null && t.endsAt - now > MAX_TIMER_MS + TIMER_SKEW_MS) return null;
    return t;
  }
  startTimer(durationMs: number, by: Author, now = Date.now()): Timer {
    const d = Math.round(Math.min(MAX_TIMER_MS, Math.max(1000, durationMs)));
    const t: Timer = { id: randomId(), durationMs: d, endsAt: now + d, remainingMs: null, by: Author.parse(by) };
    this.tx(() => this.map.set("timer", t));
    return t;
  }
  pauseTimer(now = Date.now()): Timer | null {
    const t = this.timer(now);
    if (!t || t.endsAt === null) return t;
    const next: Timer = { ...t, endsAt: null, remainingMs: timerRemaining(t, now) };
    this.tx(() => this.map.set("timer", next));
    return next;
  }
  resumeTimer(now = Date.now()): Timer | null {
    const t = this.timer(now);
    if (!t || t.endsAt !== null) return t;
    const next: Timer = { ...t, endsAt: now + (t.remainingMs ?? 0), remainingMs: null };
    this.tx(() => this.map.set("timer", next));
    return next;
  }
  /** Add (or with a negative value, remove) time. */
  addTime(ms: number, now = Date.now()): Timer | null {
    const t = this.timer(now);
    if (!t) return null;
    const left = Math.min(MAX_TIMER_MS, Math.max(0, timerRemaining(t, now) + ms));
    const next: Timer =
      t.endsAt === null
        ? { ...t, remainingMs: Math.round(left) }
        : { ...t, endsAt: Math.round(now + left), durationMs: Math.max(1000, Math.min(MAX_TIMER_MS, Math.round(t.durationMs + ms))) };
    this.tx(() => this.map.set("timer", next));
    return next;
  }
  stopTimer() {
    this.tx(() => this.map.set("timer", null));
  }

  // ---- presentation ----
  presentation(): Presentation | null {
    return parse(Presentation, this.map.get("presentation"));
  }
  startPresentation(by: Author, frameId: string | null, now = Date.now()): Presentation {
    const p: Presentation = { id: randomId(), by: Author.parse(by), frameId, startedAt: now };
    Presentation.parse(p);
    this.tx(() => this.map.set("presentation", p));
    return p;
  }
  /** Move the current presentation to another slide. False when nobody presents. */
  showSlide(frameId: string | null): boolean {
    const p = this.presentation();
    if (!p) return false;
    const next = Presentation.parse({ ...p, frameId });
    this.tx(() => this.map.set("presentation", next));
    return true;
  }
  stopPresentation() {
    this.tx(() => this.map.set("presentation", null));
  }

  // ---- voting ----
  vote(): Vote | null {
    return parse(Vote, this.map.get("vote"));
  }
  startVote(title: string, votesPerPerson: number, by: Author, now = Date.now()): Vote {
    const old = this.vote();
    const v: Vote = Vote.parse({
      id: randomId(),
      title: cleanText(title, MAX_VOTE_TITLE),
      votesPerPerson: Math.round(Math.min(MAX_VOTES_PER_PERSON, Math.max(1, votesPerPerson))),
      status: "open",
      by,
      createdAt: now,
    });
    this.tx(() => {
      if (old) this.clearBallots(old.id);
      this.map.set("vote", v);
    });
    return v;
  }
  closeVote(): Vote | null {
    const v = this.vote();
    if (!v || v.status === "closed") return v;
    const next: Vote = { ...v, status: "closed" };
    this.tx(() => this.map.set("vote", next));
    return next;
  }
  /** Remove the vote and its ballots. */
  clearVote() {
    const v = this.vote();
    this.tx(() => {
      if (v) this.clearBallots(v.id);
      this.map.set("vote", null);
    });
  }
  /** Delete every ballot of one vote or poll. */
  private clearBallots(id: string) {
    for (const k of [...this.ballots.keys()]) if (k.startsWith(`${id}|`)) this.ballots.delete(k);
  }
  /** One voter's shape ids for the current vote (repeats allowed: one entry per dot). */
  ballot(voterKey: string): string[] {
    const v = this.vote();
    return v ? readBallot(this.ballots.get(`${v.id}|${voterKey}`), v.votesPerPerson) : [];
  }
  /** Replace a voter's ballot. Throws when no open vote or over the limit. */
  setBallot(voterKey: string, shapeIds: string[]) {
    const v = this.vote();
    if (!v || v.status !== "open") throw new Error("no open vote");
    if (!KEY.test(voterKey)) throw new Error("bad voter key");
    if (shapeIds.length > v.votesPerPerson) throw new Error(`only ${v.votesPerPerson} votes per person`);
    for (const id of shapeIds) if (!isShapeIdRef(id)) throw new Error(`bad shape id ${id}`);
    this.tx(() => this.ballots.set(`${v.id}|${voterKey}`, [...shapeIds]));
  }
  /** All ballots of the current vote. */
  ballotsOf(): Array<{ voterKey: string; shapeIds: string[] }> {
    const v = this.vote();
    if (!v) return [];
    const out: Array<{ voterKey: string; shapeIds: string[] }> = [];
    const prefix = `${v.id}|`;
    this.ballots.forEach((val, k) => {
      if (!k.startsWith(prefix)) return;
      const voterKey = k.slice(prefix.length);
      if (KEY.test(voterKey)) out.push({ voterKey, shapeIds: readBallot(val, v.votesPerPerson) });
    });
    return out;
  }
  results(exists?: (id: string) => boolean): { voters: number; rows: TallyRow[] } {
    const b = this.ballotsOf().filter((x) => x.shapeIds.length);
    return { voters: b.length, rows: tally(b.map((x) => x.shapeIds), exists) };
  }

  // ---- poll ----
  /** The poll, or null. One ending further out than MAX_POLL_MS (plus skew) is ignored. */
  poll(now = Date.now()): Poll | null {
    const p = parse(Poll, this.map.get("poll"));
    if (p && p.endsAt - now > MAX_POLL_MS + TIMER_SKEW_MS) return null;
    return p;
  }
  /**
   * Start a poll (replaces any poll and its ballots). Text is cleaned and capped, empty
   * options dropped, the duration clamped to MIN_POLL_MS..MAX_POLL_MS. Throws with fewer
   * than MIN_POLL_OPTIONS options or no question.
   */
  startPoll(question: string, options: readonly string[], durationMs: number, by: Author, now = Date.now()): Poll {
    const opts = (Array.isArray(options) ? options : [])
      .map((o) => cleanText(o, MAX_POLL_OPTION))
      .filter((o) => o.length > 0)
      .slice(0, MAX_POLL_OPTIONS);
    if (opts.length < MIN_POLL_OPTIONS) throw new Error(`a poll needs at least ${MIN_POLL_OPTIONS} options`);
    const q = cleanText(question, MAX_POLL_QUESTION);
    if (!q) throw new Error("a poll needs a question");
    const ms = Number.isFinite(durationMs) ? durationMs : MIN_POLL_MS;
    const d = Math.round(Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, ms)));
    const old = parse(Poll, this.map.get("poll"));
    const p = Poll.parse({ id: randomId(), question: q, options: opts, endsAt: now + d, closedAt: null, by, createdAt: now });
    this.tx(() => {
      if (old) this.clearBallots(old.id);
      this.map.set("poll", p);
    });
    return p;
  }
  /** End the poll now; results stay. */
  closePoll(now = Date.now()): Poll | null {
    const p = this.poll(now);
    if (!p || !pollOpen(p, now)) return p;
    const next: Poll = { ...p, closedAt: now };
    this.tx(() => this.map.set("poll", next));
    return next;
  }
  /** Remove the poll and its ballots. */
  clearPoll() {
    const p = parse(Poll, this.map.get("poll"));
    this.tx(() => {
      if (p) this.clearBallots(p.id);
      this.map.set("poll", null);
    });
  }
  /** One voter's chosen option index, or null. */
  pollBallot(voterKey: string): number | null {
    const p = this.poll();
    return p ? readPollBallot(this.ballots.get(`${p.id}|${voterKey}`), p.options.length) : null;
  }
  /** Set (or with null, withdraw) a voter's choice. Throws when no open poll, bad key or bad option. */
  setPollBallot(voterKey: string, index: number | null, now = Date.now()) {
    const p = this.poll(now);
    if (!p || !pollOpen(p, now)) throw new Error("no open poll");
    if (!KEY.test(voterKey)) throw new Error("bad voter key");
    if (index !== null && readPollBallot(index, p.options.length) === null) throw new Error(`option must be 0 to ${p.options.length - 1}`);
    const k = `${p.id}|${voterKey}`;
    this.tx(() => (index === null ? this.ballots.delete(k) : this.ballots.set(k, index)));
  }
  /** Ballot counts per option of the current poll. */
  pollResults(): { voters: number; counts: number[] } {
    const p = this.poll();
    if (!p) return { voters: 0, counts: [] };
    const picks: number[][] = [];
    const prefix = `${p.id}|`;
    this.ballots.forEach((val, k) => {
      if (!k.startsWith(prefix) || !KEY.test(k.slice(prefix.length))) return;
      const i = readPollBallot(val, p.options.length);
      if (i !== null) picks.push([i]);
    });
    return { voters: picks.length, counts: countPicks(picks, p.options.length) };
  }

  // ---- chat ----
  messages(limit = MAX_CHAT): ChatMessage[] {
    const all = this.chat.toArray();
    const out: ChatMessage[] = [];
    for (let i = Math.max(0, all.length - limit); i < all.length; i++) {
      const m = parse(ChatMessage, all[i]);
      if (m) out.push(m);
    }
    return out;
  }
  sendMessage(text: string, by: Author, now = Date.now()): ChatMessage {
    const m = ChatMessage.parse({ id: randomId(), by, text: cleanText(text, MAX_CHAT_TEXT), at: now });
    this.tx(() => {
      this.chat.push([m]);
      const over = this.chat.length - MAX_CHAT;
      if (over > 0) this.chat.delete(0, over);
    });
    return m;
  }

  // ---- reactions ----
  react(emoji: string, by: Author, now = Date.now()): Reaction {
    const r = Reaction.parse({ id: randomId(), by, emoji, at: now });
    this.tx(() => {
      this.reactions.push([r]);
      const over = this.reactions.length - MAX_REACTIONS;
      if (over > 0) this.reactions.delete(0, over);
    });
    return r;
  }
}

function readBallot(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((id): id is string => isShapeIdRef(id)).slice(0, max);
}

function readPollBallot(v: unknown, options: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < options ? v : null;
}
