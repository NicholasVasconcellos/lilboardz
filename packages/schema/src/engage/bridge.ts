/**
 * Bridge between the board doc and the engage doc (plan 01, 5.4). Pure functions over
 * two docs, so the web host and the MCP server run the same code. Timers (throttle,
 * close settle) belong to the caller.
 */
import * as Y from "yjs";
import { ROOT_MAP } from "../index";
import { byCodeUnit } from "./aggregate";
import type { EngageDoc, SnapshotOpts } from "./doc";
import { getKind, holdLocked, isBackground, parseDef, publicDef } from "./registry";
import { ActivitySnapshot, type StoredDef } from "./types";
import { syncMedia } from "./mediaSync";
import type { StampAuth } from "./stampAuth";

/** Origin for bridge writes to the board doc. Not tracked by undo managers. */
export const BRIDGE_ORIGIN = { source: "engage-bridge" } as const;

export interface BoardActivity {
  def: StoredDef;
  results: ActivitySnapshot | null;
}
export interface BoardView {
  activity(id: string): BoardActivity | undefined;
  activityIds(): string[];
}

export type CardState = "draft" | "open" | "closed";

/** Card state from its snapshot and the live session id (3.2). */
export function cardState(results: ActivitySnapshot | null | undefined, liveSessionId: string | null): CardState {
  if (!results) return "draft";
  return results.state === "open" && results.session === liveSessionId ? "open" : "closed";
}

/** Read a snapshot value from a record field. */
export function readSnapshot(v: unknown): ActivitySnapshot | null {
  const r = ActivitySnapshot.safeParse(v);
  return r.success ? r.data : null;
}

/** The def to publish for a board def (redacted by `toPublic` until revealed). */
export function publishedFor(def: StoredDef, revealed: boolean): StoredDef {
  const d = parseDef(def);
  if (d) return publicDef(d, revealed) as StoredDef;
  // A def this client can't parse (unknown kind: an older co-host tab) may still hold answers:
  // never publish the fields kinds keep secret until a reveal.
  if (revealed) return def;
  const { correct: _correct, ...rest } = def as StoredDef & { correct?: unknown };
  return rest as StoredDef;
}

/**
 * The host's reveal decision for an activity. It lives on the board snapshot (`results.revealed`
 * of this session and revision), which only board members write: the engage doc's `revealed`
 * is a copy for phones that participants can rewrite, so bridges never trust it.
 */
export function boardRevealed(
  results: ActivitySnapshot | null | undefined,
  pub: { revision: number },
  sessionId: string | null | undefined,
): boolean {
  return results?.revealed === true && !!sessionId && results.session === sessionId && results.rev === pub.revision;
}

/** Options for bridge passes that may stop activities (stamp sweep, auto reveal). */
export interface BridgeOpts {
  now?: number;
  /** Signs and checks stamps (every bridge passes it). */
  auth?: StampAuth;
  /** This bridge's arrival clock for an activity (web host), if any. */
  arrival?: (id: string) => ((key: string) => number | null) | undefined;
  /** An activity this pass stopped was revealed (auto reveal): record it on the board (`recordReveal`). */
  onReveal?: (id: string) => void;
}

function closeVia(engage: EngageDoc, board: BoardView | null | undefined, id: string, opts: BridgeOpts): boolean {
  const onReveal = opts.onReveal;
  return closeActivity(engage, id, board?.activity(id)?.def, {
    arrival: opts.arrival?.(id),
    now: opts.now,
    auth: opts.auth,
    onReveal: onReveal && (() => onReveal(id)),
  });
}

/**
 * Start or reopen through the bridge: the activities `EngageDoc.open` would close (other
 * foreground ones; for a background start, the open one of its kind) are stopped with
 * `closeActivity` first, so their stamps are swept and auto reveal runs.
 */
export function openActivity(engage: EngageDoc, board: BoardView | null, id: string, def: StoredDef, opts: BridgeOpts = {}): void {
  const s = engage.session();
  if (!s || s.endedAt !== null) throw new Error("no live session");
  const now = opts.now ?? Date.now();
  const background = isBackground(def);
  const kindOf = (d: unknown) => (d as { kind?: unknown } | null)?.kind;
  engage.doc.transact(() => {
    for (const o of engage.activities()) {
      if (o.id === id || o.pub.state !== "open") continue;
      const bg = isBackground(o.pub.def);
      if (background ? bg && kindOf(o.pub.def) === def.kind : !bg) closeVia(engage, board, o.id, { ...opts, now });
    }
    engage.open(id, guardDef(engage, id, def), now);
  }, engage.origin);
}

/**
 * The def to publish for an activity already in the engage doc: structural edits (outside the
 * kind's `liveFields`) are held while it is open or has answers, so stored answers keep matching
 * the published def (#116, #129). A switch to anonymous goes out and strips stored names (#141).
 */
function guardDef(engage: EngageDoc, id: string, next: StoredDef): StoredDef {
  const pub = engage.activity(id);
  if (!pub || JSON.stringify(pub.def) === JSON.stringify(next)) return next;
  const respondents = engage.collect(id)?.respondents ?? 0;
  const prev = pub.def as StoredDef;
  if (respondents > 0 && parseDef(prev)?.anonymous === false && parseDef(next)?.anonymous === true) engage.stripNames(id);
  return holdLocked(prev, next, { open: pub.state === "open", respondents });
}

/** Stop every open activity through `closeActivity` (before `EngageDoc.endSession`). */
export function closeAll(engage: EngageDoc, board: BoardView | null, opts: BridgeOpts = {}): void {
  const now = opts.now ?? Date.now();
  engage.doc.transact(() => {
    for (const { id, pub } of engage.activities()) if (pub.state === "open") closeVia(engage, board, id, { ...opts, now });
  }, engage.origin);
}

/** A stopped activity whose kind can't reopen (quiz) still holds this run's answers or reveal. */
export function mustResetFirst(engage: EngageDoc, id: string, hasResults: boolean): boolean {
  const pub = engage.activity(id);
  const d = pub && parseDef(pub.def);
  if (!pub || !d || pub.state !== "closed" || !getKind(d.kind)?.noControls?.includes("reopen")) return false;
  return hasResults || pub.revealed || (engage.collect(id)?.respondents ?? 0) > 0;
}

/**
 * Board to engage: republish defs that changed, remove activities whose card is gone, keep one
 * open. The full def goes out only when the board says it was revealed and the activity is stopped;
 * a `revealed` flag a participant wrote into the engage doc is put back.
 */
export function syncDefs(board: BoardView, engage: EngageDoc, opts: BridgeOpts = {}): void {
  const s = engage.session();
  if (!s) return;
  for (const { id, pub } of engage.activities()) {
    const card = board.activity(id);
    if (!card) {
      engage.remove(id);
      continue;
    }
    const show = pub.state === "closed" && boardRevealed(card.results, pub, s.id);
    engage.republish(id, guardDef(engage, id, publishedFor(card.def, show)), show);
    // hideResults is a live field: a change to the checkbox hides or shows results now.
    const hide = (card.def as { hideResults?: unknown }).hideResults === true;
    if (hide !== ((pub.def as { hideResults?: unknown }).hideResults === true)) engage.setHidden(id, hide);
  }
  enforceOneOpen(engage, board, opts);
}

/** Rule 3: at most one open foreground activity; every host picks the same one. Others stop via `closeActivity`. */
export function enforceOneOpen(engage: EngageDoc, board: BoardView | null = null, opts: BridgeOpts = {}): void {
  const s = engage.session();
  const open = engage.activities().filter((a) => a.pub.state === "open" && !isBackground(a.pub.def));
  if (open.length <= 1) return;
  const keep =
    open.find((a) => a.id === s?.current) ??
    [...open].sort((a, b) => b.pub.openedAt - a.pub.openedAt || byCodeUnit(b.id, a.id))[0]!;
  const now = opts.now ?? Date.now();
  for (const a of open) if (a.id !== keep.id) closeVia(engage, board, a.id, { ...opts, now });
}

/** The `revealed` flag `EngageDoc.snapshot` would write (only kinds with `toPublic` carry it), without aggregating. */
function revealedFlag(pub: { def: unknown }, revealed: boolean): boolean {
  const d = parseDef(pub.def);
  return d && getKind(d.kind)?.toPublic ? revealed : false;
}

/** Kinds whose closed snapshot follows moderation and Hide/Show (registry `refreshClosed`). */
function refreshesClosed(def: unknown): boolean {
  const d = parseDef(def);
  return !!(d && getKind(d.kind)?.refreshClosed);
}

/**
 * Engage to board: the snapshot to store for one activity, or undefined for "leave as is".
 * A closed activity whose board snapshot is already closed for the same session and
 * revision is frozen (late answers are not folded in); only hidden/revealed flags follow.
 * Background kinds are not frozen: their aggregate ignores late answers itself (`ctx.closedAt`).
 * A closed activity with no board snapshot (reset) stays a draft.
 * The reveal comes from the board (`current`, see `boardRevealed`) unless `opts.revealed` is given.
 */
export function nextSnapshot(
  current: ActivitySnapshot | null | undefined,
  engage: EngageDoc,
  id: string,
  opts?: SnapshotOpts,
): ActivitySnapshot | null | undefined {
  const pub = engage.activity(id);
  const s = engage.session();
  if (!pub || !s) return undefined;
  const revealed = opts?.revealed ?? boardRevealed(current, pub, s.id);
  // Closed with no board snapshot: the card was reset (Draft). Never resurrect it as "Closed, 0 answers".
  if (pub.state === "closed" && !current && pub.revision > 0 && (engage.collect(id)?.respondents ?? 0) === 0) return undefined;
  // Background kinds (Q&A) keep folding in facilitator changes after Stop (00, 5.5).
  if (
    current &&
    !refreshesClosed(pub.def) &&
    pub.state === "closed" &&
    !isBackground(pub.def) &&
    current.state === "closed" &&
    current.session === s.id &&
    current.rev === pub.revision &&
    (current.revealed ?? false) === revealedFlag(pub, revealed)
  ) {
    if (current.hidden === pub.hideResults) return undefined;
    return { ...current, hidden: pub.hideResults };
  }
  const snap = engage.snapshot(id, { ...opts, revealed });
  if (!snap) return undefined;
  return JSON.stringify(snap) === JSON.stringify(current ?? null) ? undefined : snap;
}

// ---------------------------------------------------------------------------
// Board doc helpers (plain Y.Doc, no store): used by the MCP server and tests.
// ---------------------------------------------------------------------------

/** A BoardView over a raw board doc (records map). */
export function boardViewOf(doc: Y.Doc): BoardView {
  const records = doc.getMap<unknown>(ROOT_MAP);
  const read = (id: string): BoardActivity | undefined => {
    const m = records.get(id);
    if (!(m instanceof Y.Map) || m.get("type") !== "activity") return undefined;
    const props = m.get("props") as { def?: unknown } | undefined;
    const def = props?.def;
    if (!def || typeof def !== "object" || typeof (def as { kind?: unknown }).kind !== "string") return undefined;
    return { def: def as StoredDef, results: readSnapshot(m.get("results")) };
  };
  return {
    activity: read,
    activityIds: () => [...records.keys()].filter((id) => read(id) !== undefined).sort(byCodeUnit),
  };
}

/** Write a snapshot (or null) to a record's `results` field with an origin outside undo. */
export function writeResults(doc: Y.Doc, id: string, snap: ActivitySnapshot | null, origin: unknown = BRIDGE_ORIGIN): boolean {
  const m = doc.getMap<unknown>(ROOT_MAP).get(id);
  if (!(m instanceof Y.Map)) return false;
  if (JSON.stringify(m.get("results") ?? null) === JSON.stringify(snap)) return false;
  doc.transact(() => m.set("results", snap), origin);
  return true;
}

/**
 * One bridge pass over raw docs: syncDefs, then a snapshot for every published activity.
 * Returns the ids whose board results changed. Callers that need throttling or a close
 * settle delay (the web host) use syncDefs/nextSnapshot directly.
 */
export function bridgeOnce(board: Y.Doc, engage: EngageDoc, opts?: { now?: number; origin?: unknown; auth?: StampAuth }): string[] {
  const view = boardViewOf(board);
  const rec = { auth: opts?.auth, origin: opts?.origin };
  syncDefs(view, engage, { now: opts?.now, auth: opts?.auth, onReveal: (id) => recordReveal(board, engage, id, rec) });
  syncMedia(board, engage, (id) => view.activity(id)?.def);
  const changed: string[] = [];
  for (const { id } of engage.activities()) {
    const card = view.activity(id);
    if (!card) continue;
    const next = nextSnapshot(card.results, engage, id, { def: card.def, peers: peersOf(view, id), auth: opts?.auth });
    if (next !== undefined && writeResults(board, id, next, opts?.origin)) changed.push(id);
  }
  return changed;
}

/**
 * Record a reveal on a raw board doc: the snapshot with `revealed: true` (the board snapshot is
 * where the reveal decision lives, see `boardRevealed`). For `closeActivity`'s `onReveal`.
 */
export function recordReveal(
  board: Y.Doc,
  engage: EngageDoc,
  id: string,
  opts: { auth?: StampAuth; origin?: unknown; openedAt?: number } = {},
): boolean {
  const view = boardViewOf(board);
  const card = view.activity(id);
  if (!card) return false;
  const snap = engage.snapshot(id, { def: card.def, peers: peersOf(view, id), revealed: true, auth: opts.auth, openedAt: opts.openedAt });
  return !!snap && writeResults(board, id, snap, opts.origin);
}

/**
 * The facilitator's reveal on raw docs (MCP, tests): only a stopped activity of a kind with
 * `toPublic`. Records it on the board, then publishes the full def. False when it can't.
 */
export function revealActivity(board: Y.Doc, engage: EngageDoc, id: string, opts: { auth?: StampAuth; origin?: unknown } = {}): boolean {
  const card = boardViewOf(board).activity(id);
  const pub = engage.activity(id);
  const d = card && parseDef(card.def);
  if (!card || !pub || pub.state !== "closed" || !d || !getKind(d.kind)?.toPublic) return false;
  recordReveal(board, engage, id, opts);
  engage.setRevealed(id, true, card.def);
  return true;
}

/** Other activity cards with their parsed def and results data (for `derive`). */
export function peersOf(view: BoardView, exceptId: string): NonNullable<SnapshotOpts["peers"]> {
  const out: NonNullable<SnapshotOpts["peers"]> = [];
  for (const id of view.activityIds()) {
    if (id === exceptId) continue;
    const a = view.activity(id);
    const d = a && parseDef(a.def);
    if (a && d) out.push({ def: d, results: a.results?.data ?? null });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Timed and stamped kinds (plan 08): shared by the web host and the MCP server.
// ---------------------------------------------------------------------------

/** The def a bridge works with: the board's (full) def when it is the same kind, else the published one. */
function bridgeDef(pubDef: unknown, boardDef: unknown) {
  const pd = parseDef(pubDef);
  const bd = boardDef === undefined ? null : parseDef(boardDef);
  return bd && pd && bd.kind === pd.kind ? bd : pd;
}

/**
 * Run a kind's `stamp` step for one activity and write the new stamps. Only while open, or once
 * at close (`sweep`). Returns the number of stamps written.
 */
export function stampActivity(
  engage: EngageDoc,
  id: string,
  boardDef: unknown,
  opts: { arrival?: (key: string) => number | null; now?: number; sweep?: boolean; auth?: StampAuth } = {},
): number {
  const pub = engage.activity(id);
  if (!pub) return 0;
  const sweep = opts.sweep ?? false;
  if (pub.state !== "open" && !sweep) return 0;
  const def = bridgeDef(pub.def, boardDef);
  const kind = def && getKind(def.kind);
  if (!def || !kind?.stamp) return 0;
  const c = engage.collect(id, { def });
  if (!c) return 0;
  const s = engage.session();
  if (opts.auth && !s) return 0; // nothing to sign with: write nothing rather than unsigned stamps
  const seal = opts.auth && s ? opts.auth.seal(s.id, id) : undefined;
  let writes: Array<{ key: string; value: unknown; replace?: boolean }>;
  try {
    writes = kind.stamp(def, pub, { responses: c.responses, extra: c.extra }, opts.arrival ?? (() => null), opts.now ?? Date.now(), sweep, seal);
  } catch {
    return 0;
  }
  return engage.writeStamps(id, kind, writes);
}

/**
 * Stop an activity the way every bridge does: one stamp sweep, close, then reveal when the
 * kind reveals on close (needs the board's full def). One transaction. Returns true when it
 * revealed: the caller records that on the board (`onReveal`, see `boardRevealed`), or the
 * next `syncDefs` takes the reveal back.
 */
export function closeActivity(
  engage: EngageDoc,
  id: string,
  boardDef: unknown,
  opts: { arrival?: (key: string) => number | null; now?: number; auth?: StampAuth; onReveal?: () => void } = {},
): boolean {
  const pub = engage.activity(id);
  if (!pub || pub.state !== "open") return false;
  const now = opts.now ?? Date.now();
  let revealed = false;
  engage.doc.transact(() => {
    stampActivity(engage, id, boardDef, { arrival: opts.arrival, now, sweep: true, auth: opts.auth });
    engage.close(id, now);
    const full = boardDef === undefined ? null : parseDef(boardDef);
    const kind = full && getKind(full.kind);
    if (full && kind?.toPublic && kind.revealOnClose?.(full)) {
      revealed = true;
      opts.onReveal?.();
      engage.setRevealed(id, true, full as StoredDef);
    }
  }, engage.origin);
  return revealed;
}

/** When a timed activity closes by itself, on the host clock (`openedAt` + `closeAfterMs`), or null. */
export function closesAt(pub: { def: unknown; openedAt: number }, boardDef?: unknown): number | null {
  const def = bridgeDef(pub.def, boardDef);
  const kind = def && getKind(def.kind);
  const ms = def && kind?.closeAfterMs ? kind.closeAfterMs(def) : null;
  return ms === null || ms === undefined ? null : pub.openedAt + ms;
}

/**
 * Close open timed activities whose time ran out by the wall clock (bridges without their own
 * timers: MCP). `openedAt` gives the open time this bridge trusts (`OpenTimes`). Returns the closed ids.
 */
export function closeOverdue(
  engage: EngageDoc,
  board: BoardView,
  now = Date.now(),
  opts: Omit<BridgeOpts, "now"> & { openedAt?: (id: string, pub: { state: "open" | "closed"; revision: number; openedAt: number }) => number } = {},
): string[] {
  const out: string[] = [];
  for (const { id, pub } of engage.activities()) {
    if (pub.state !== "open") continue;
    const card = board.activity(id);
    const at = closesAt({ def: pub.def, openedAt: opts.openedAt?.(id, pub) ?? pub.openedAt }, card?.def);
    if (at !== null && now >= at) {
      closeVia(engage, board, id, { ...opts, now });
      out.push(id);
    }
  }
  return out;
}

/**
 * A bridge's memory of when each open phase began (plan 08 review). Participants can rewrite
 * `openedAt` in the engage doc; a bridge keeps the first value it saw for an activity and
 * revision while the activity stays open, and forgets it once it sees the activity stopped.
 */
export class OpenTimes {
  private m = new Map<string, { rev: number; at: number }>();
  constructor(private readonly cap = 1000) {}
  /** The open time to trust for `key` (any stable id, e.g. `${engageId}|${activityId}`). */
  of(key: string, pub: { state: "open" | "closed"; revision: number; openedAt: number }): number {
    if (pub.state !== "open") {
      this.m.delete(key);
      return pub.openedAt;
    }
    const e = this.m.get(key);
    if (e && e.rev === pub.revision) return e.at;
    this.m.delete(key);
    if (this.m.size >= this.cap) this.m.delete(this.m.keys().next().value!);
    this.m.set(key, { rev: pub.revision, at: pub.openedAt });
    return pub.openedAt;
  }
  /** This bridge opened (or reopened) it itself at `at`. */
  set(key: string, revision: number, at: number) {
    this.m.delete(key);
    if (this.m.size >= this.cap) this.m.delete(this.m.keys().next().value!);
    this.m.set(key, { rev: revision, at });
  }
}
