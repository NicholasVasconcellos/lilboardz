/**
 * Decoded pin pictures for the board canvas (plan 11, 9 "pinMedia"). Bytes come from the board
 * doc's `engageMedia` map and are checked with `checkMedia` before a Blob is made; the picture
 * is drawn from a `blob:` URL (CSP img-src already allows blob:).
 *
 * The editor attaches its board doc once (`attachPinMedia`), so card drawers and the pin editor
 * form, which only get a def, can reach the bytes.
 */
import type * as Y from "yjs";
import type { Editor } from "../../../app/engine/editor";
import { boardMedia, mediaBytes, type PinImageRef } from "@open-board/schema/engage";

/**
 * Decoded size (RGBA) of the pictures kept. A picture used in the last KEEP_RECENT_MS (drawn this
 * frame, on screen) is never evicted, so a board with many pictures in view goes over the budget
 * instead of decoding them again every frame; the rest are evicted, least recently used first.
 */
export const MAX_DECODED_BYTES = 25_000_000;
const KEEP_RECENT_MS = 2000;

interface Entry {
  img: HTMLImageElement;
  url: string;
  /** Decoded size estimate (w x h x 4). */
  size: number;
  used: number;
  /** The browser couldn't decode the bytes (corrupt body behind a valid header). */
  failed?: boolean;
}
const cache = new Map<string, Entry>();
let decoded = 0;
const listeners = new Set<() => void>();
let doc: Y.Doc | null = null;

export interface PinBoardHost {
  doc: Y.Doc;
  /** Redraw the canvas. */
  render(): void;
  /** The board editor (captures of frames and the selection). */
  editor?: Editor;
}
let host: PinBoardHost | null = null;

/** The board doc the pin pictures come from. Returns detach. */
export function attachPinMedia(h: PinBoardHost): () => void {
  host = h;
  doc = h.doc;
  const map = boardMedia(h.doc);
  const off = onPinImageLoaded(() => h.render());
  const onMap = () => {
    // A picture arrived or was removed: drop stale entries, then redraw the canvas and tell the
    // editor form (listeners include h.render).
    for (const [id, e] of cache) if (!map.has(id)) drop(id, e);
    listeners.forEach((l) => l());
  };
  map.observe(onMap);
  return () => {
    map.unobserve(onMap);
    off();
    if (host === h) {
      host = null;
      doc = null;
      for (const [id, e] of cache) drop(id, e);
    }
  };
}

/** The attached board doc (pin editor form: uploads and captures write here). */
export function pinBoardDoc(): Y.Doc | null {
  return doc;
}

export function onPinImageLoaded(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function drop(id: string, e: Entry) {
  if (cache.get(id) === e) decoded -= e.size;
  cache.delete(id);
  if (typeof URL !== "undefined" && URL.revokeObjectURL) URL.revokeObjectURL(e.url);
}

/** The board's verified bytes for a ref, or null. */
export function pinBytes(ref: PinImageRef | null | undefined): Uint8Array | null {
  return doc ? mediaBytes(boardMedia(doc), ref) : null;
}

/** Decoded bytes held by the cache (tests). */
export function pinCacheBytes(): number {
  return decoded;
}

/** Evict least recently used pictures not used lately until the cache fits MAX_DECODED_BYTES. */
function evict(now: number) {
  for (const [k, v] of cache) {
    if (decoded <= MAX_DECODED_BYTES || now - v.used < KEEP_RECENT_MS) break;
    drop(k, v);
  }
}

/**
 * "ready" with the image, "loading", "missing" (no valid bytes on the board), or "bad" (valid
 * bytes the browser can't decode).
 */
export function pinImage(ref: PinImageRef | null | undefined): { state: "ready"; img: HTMLImageElement } | { state: "loading" | "missing" | "bad" } {
  if (!ref) return { state: "missing" };
  const now = Date.now();
  let e = cache.get(ref.id);
  if (!e) {
    const bytes = pinBytes(ref);
    if (!bytes || typeof Image === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return { state: "missing" };
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: ref.mime }));
    const img = new Image();
    img.decoding = "async";
    const entry: Entry = { img, url, size: ref.w * ref.h * 4, used: now };
    img.onload = () => listeners.forEach((l) => l());
    img.onerror = () => {
      entry.failed = true;
      listeners.forEach((l) => l());
    };
    img.src = url;
    e = entry;
    cache.set(ref.id, e);
    decoded += e.size;
  } else {
    e.used = now;
    cache.delete(ref.id);
    cache.set(ref.id, e);
  }
  evict(now);
  if (e.failed) return { state: "bad" };
  return e.img.complete && e.img.naturalWidth > 0 ? { state: "ready", img: e.img } : { state: "loading" };
}

/** Wait until every pin picture in the list can be drawn (PNG export, capture). */
export async function preloadPinImages(shapes: Iterable<{ type: string; props?: unknown }>): Promise<void> {
  const waits: Array<Promise<unknown>> = [];
  for (const s of shapes) {
    if (s.type !== "activity") continue;
    const def = (s.props as { def?: { kind?: string; image?: PinImageRef | null } } | undefined)?.def;
    if (def?.kind !== "pin" || !def.image) continue;
    pinImage(def.image);
    const e = cache.get(def.image.id);
    if (e && !e.img.complete) waits.push(e.img.decode().catch(() => undefined));
  }
  await Promise.all(waits);
}

/** The editor-like object capture needs (set by the editor; tests set a fake). */
export function pinHost(): PinBoardHost | null {
  return host;
}
