/**
 * Media maps for pin activities (plan 11, 6.3 and 7). Board doc `engageMedia` holds every
 * pin card's picture; the engage doc `media` holds the picture of the pin activity on devices
 * now, plus the last one only while both fit MAX_ENGAGE_MEDIA_BYTES (a late joiner's first sync
 * stays small).
 */
import * as Y from "yjs";
import { ROOT_MAP } from "../index";
import { byCodeUnit } from "./aggregate";
import type { EngageDoc } from "./doc";
import { ENGAGE_MEDIA_MAP, MAX_BOARD_MEDIA_BYTES, MAX_ENGAGE_MEDIA_BYTES, MAX_ENGAGE_MEDIA_ENTRIES, MEDIA_MAP, MEDIA_ORPHANS_MAP, MEDIA_ORPHAN_GRACE_MS, checkMedia, refFor, type MediaRef } from "./media";
import { PinDef, PinImageRef } from "./pin";

export const boardMedia = (doc: Y.Doc) => doc.getMap<unknown>(MEDIA_MAP);
export const engageMedia = (doc: Y.Doc) => doc.getMap<unknown>(ENGAGE_MEDIA_MAP);

/** The image ref of a stored def when it is a valid pin def with a picture. */
export function pinImageOf(def: unknown): PinImageRef | null {
  if (!def || typeof def !== "object" || (def as { kind?: unknown }).kind !== "pin") return null;
  const r = PinImageRef.safeParse((def as { image?: unknown }).image);
  return r.success ? r.data : null;
}

/** Media ids referenced by activity cards on the board. */
export function referencedMedia(board: Y.Doc): Set<string> {
  const out = new Set<string>();
  for (const v of board.getMap<unknown>(ROOT_MAP).values()) {
    if (!(v instanceof Y.Map) || v.get("type") !== "activity") continue;
    const ref = pinImageOf((v.get("props") as { def?: unknown } | undefined)?.def);
    if (ref) out.add(ref.id);
  }
  return out;
}

/** Bytes of the board's media entries that hold valid-looking pictures (Uint8Array). */
export function boardMediaBytes(board: Y.Doc): number {
  let n = 0;
  for (const v of boardMedia(board).values()) if (v instanceof Uint8Array) n += v.length;
  return n;
}

/** Verified bytes for a ref from a media map, or null. */
export function mediaBytes(map: Y.Map<unknown>, ref: MediaRef | null | undefined): Uint8Array | null {
  if (!ref) return null;
  const v = map.get(ref.id);
  return checkMedia(ref, v) ? v : null;
}

/** Board picture budget is full. Deleted cards keep their pictures for MEDIA_ORPHAN_GRACE_MS (a day). */
export const BOARD_MEDIA_FULL = "This board has too many pictures in pin activities. Delete an old pin activity; its picture is removed a day later, which frees up space.";

/**
 * Store a picture in the board's media map (skipped when already there). Returns its ref, or an
 * error message (bad type or size, board budget). Runs inside the caller's transaction if any.
 */
export function putBoardMedia(board: Y.Doc, bytes: Uint8Array, origin: unknown = null): MediaRef | string {
  const ref = refFor(bytes);
  if (typeof ref === "string") return ref;
  const map = boardMedia(board);
  if (mediaBytes(map, ref)) return ref;
  if (boardMediaBytes(board) + bytes.length > MAX_BOARD_MEDIA_BYTES) {
    return BOARD_MEDIA_FULL;
  }
  board.transact(() => map.set(ref.id, bytes), origin);
  return ref;
}

/**
 * On board load: drop junk entries at once, and pictures no activity card has referenced for
 * MEDIA_ORPHAN_GRACE_MS. The first load that sees a picture unreferenced only notes the time
 * (side map, outside undo), so another tab's undo of a card delete, or a capture whose bytes are
 * written before its def, keeps the picture. Returns removed ids.
 */
export function cleanupBoardMedia(board: Y.Doc, origin: unknown = null, now = Date.now()): string[] {
  const keep = referencedMedia(board);
  const map = boardMedia(board);
  const orphans = board.getMap<unknown>(MEDIA_ORPHANS_MAP);
  const drop: string[] = [];
  const mark: string[] = [];
  const unmark: string[] = [];
  for (const k of map.keys()) {
    if (!(map.get(k) instanceof Uint8Array)) drop.push(k);
    else if (keep.has(k)) {
      if (orphans.has(k)) unmark.push(k);
    } else {
      const t = orphans.get(k);
      if (typeof t !== "number" || !Number.isFinite(t) || t > now) mark.push(k);
      else if (now - t >= MEDIA_ORPHAN_GRACE_MS) drop.push(k);
    }
  }
  for (const k of orphans.keys()) if (!map.has(k) || drop.includes(k)) unmark.push(k);
  if (drop.length || mark.length || unmark.length) {
    board.transact(() => {
      drop.forEach((k) => map.delete(k));
      unmark.forEach((k) => orphans.delete(k));
      mark.forEach((k) => orphans.set(k, now));
    }, origin);
  }
  return drop;
}

/** Why a card can't start (pin without a valid picture on the board), or null. */
export function startBlocker(board: Y.Doc, def: unknown): string | null {
  if (!def || typeof def !== "object" || (def as { kind?: unknown }).kind !== "pin") return null;
  const d = PinDef.safeParse(def);
  if (!d.success) return null; // the caller refuses invalid defs itself
  if (!d.data.image) {
    return d.data.source?.type === "shapes"
      ? "image_missing: the picture is not captured yet; keep a browser tab with this board open, or add a picture in the app"
      : "image_missing: add a picture in the app, or pass imageBase64";
  }
  if (!mediaBytes(boardMedia(board), d.data.image)) return "image_missing: the picture is missing on this board; add it again";
  return null;
}

/**
 * Board to engage: the picture devices need (the current pin activity, else the most recently
 * opened one) goes into the engage media map, and the next most recent one stays too when both
 * fit MAX_ENGAGE_MEDIA_BYTES (switching back doesn't send it again); anything else there is
 * removed. Returns true when it wrote. Pure over two docs; the web host and the MCP bridge both
 * call it after syncDefs.
 */
export function syncMedia(board: Y.Doc, engage: EngageDoc, boardDef: (id: string) => unknown): boolean {
  const s = engage.session();
  const pins: Array<{ id: string; ref: MediaRef; openedAt: number; open: boolean }> = [];
  for (const { id, pub } of engage.activities()) {
    const ref = pinImageOf(boardDef(id));
    if (ref) pins.push({ id, ref, openedAt: pub.openedAt, open: pub.state === "open" });
  }
  pins.sort((a, b) =>
    Number(b.id === s?.current) - Number(a.id === s?.current) || Number(b.open) - Number(a.open) || b.openedAt - a.openedAt || byCodeUnit(a.id, b.id),
  );
  const em = engageMedia(engage.doc);
  const bm = boardMedia(board);
  const want = new Map<string, MediaRef>();
  let total = 0;
  for (const p of pins) {
    if (want.has(p.ref.id)) continue;
    if (want.size >= MAX_ENGAGE_MEDIA_ENTRIES) break;
    if (want.size > 0) {
      // Extra pictures only when the bytes exist and fit the budget.
      if (total + p.ref.bytes > MAX_ENGAGE_MEDIA_BYTES) break;
      if (!mediaBytes(em, p.ref) && !mediaBytes(bm, p.ref)) continue;
    }
    want.set(p.ref.id, p.ref);
    total += p.ref.bytes;
  }
  const writes: Array<[string, Uint8Array]> = [];
  for (const [id, ref] of want) {
    if (mediaBytes(em, ref)) continue;
    const bytes = mediaBytes(bm, ref);
    if (bytes) writes.push([id, bytes]);
  }
  const drops = [...em.keys()].filter((k) => !want.has(k));
  if (!writes.length && !drops.length) return false;
  engage.doc.transact(() => {
    for (const k of drops) em.delete(k);
    for (const [k, b] of writes) em.set(k, b);
  }, engage.origin);
  return true;
}
