/**
 * Bridge between the board doc and the engage doc (plan 01, 5.4). Pure functions over
 * two docs, so the web host and the MCP server run the same code. Timers (throttle,
 * close settle) belong to the caller.
 */
import * as Y from "yjs";
import { ROOT_MAP } from "../index";
import { byCodeUnit } from "./aggregate";
import type { EngageDoc, SnapshotOpts } from "./doc";
import { getKind, isBackground, parseDef, publicDef } from "./registry";
import { ActivitySnapshot, type StoredDef } from "./types";
import { syncMedia } from "./mediaSync";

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
  return d ? (publicDef(d, revealed) as StoredDef) : def;
}

/** Board to engage: republish defs that changed, remove activities whose card is gone, keep one open. */
export function syncDefs(board: BoardView, engage: EngageDoc, now = Date.now()): void {
  const s = engage.session();
  if (!s) return;
  for (const { id, pub } of engage.activities()) {
    const card = board.activity(id);
    if (!card) {
      engage.remove(id);
      continue;
    }
    engage.republish(id, publishedFor(card.def, pub.revealed));
  }
  enforceOneOpen(engage, now);
}

/** Rule 3: at most one open foreground activity; every host picks the same one. */
export function enforceOneOpen(engage: EngageDoc, now = Date.now()): void {
  const s = engage.session();
  const open = engage.activities().filter((a) => a.pub.state === "open" && !isBackground(a.pub.def));
  if (open.length <= 1) return;
  const keep =
    open.find((a) => a.id === s?.current) ??
    [...open].sort((a, b) => b.pub.openedAt - a.pub.openedAt || byCodeUnit(b.id, a.id))[0]!;
  for (const a of open) if (a.id !== keep.id) engage.close(a.id, now);
}

/** The `revealed` flag `EngageDoc.snapshot` would write (only kinds with `toPublic` carry it), without aggregating. */
function revealedFlag(pub: { def: unknown; revealed: boolean }): boolean {
  const d = parseDef(pub.def);
  return d && getKind(d.kind)?.toPublic ? pub.revealed : false;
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
    (current.revealed ?? false) === revealedFlag(pub)
  ) {
    if (current.hidden === pub.hideResults) return undefined;
    return { ...current, hidden: pub.hideResults };
  }
  const snap = engage.snapshot(id, opts);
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
export function bridgeOnce(board: Y.Doc, engage: EngageDoc, opts?: { now?: number; origin?: unknown }): string[] {
  const view = boardViewOf(board);
  syncDefs(view, engage, opts?.now);
  syncMedia(board, engage, (id) => view.activity(id)?.def);
  const changed: string[] = [];
  for (const { id } of engage.activities()) {
    const card = view.activity(id);
    if (!card) continue;
    const next = nextSnapshot(card.results, engage, id, { def: card.def, peers: peersOf(view, id) });
    if (next !== undefined && writeResults(board, id, next, opts?.origin)) changed.push(id);
  }
  return changed;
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
