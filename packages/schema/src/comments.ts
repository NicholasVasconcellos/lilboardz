/**
 * Comments, stored in their own Y.Map so they stay out of the shape store,
 * the undo stack and the board file.
 *
 *   doc.getMap(COMMENTS_MAP): id -> plain JSON value (replaced as a whole)
 *     "thread:<id>"  -> CommentThread  (a pin: where it sits, resolved or not)
 *     "comment:<id>" -> CommentEntry   (one message; the first one opens the thread)
 *
 * Replies are their own keys, so two peers replying at once never clash.
 * Remote values are untrusted: read them with parseCommentValue.
 */
import { z } from "zod";
import { randomId } from "./ids";

export const COMMENTS_MAP = "comments";
export const MAX_COMMENT_TEXT = 4000;
/** Inline image as a data URL (the app shrinks pictures well below this). */
export const MAX_COMMENT_IMAGE = 400_000;
/** Comment messages this client loads at most (only messages of loaded threads count). */
export const MAX_COMMENT_ENTRIES = 5000;
/** Comment threads this client loads at most (read before any message, with their own cap). */
export const MAX_COMMENT_THREADS = 1000;
/** Largest createdAt a comment may carry. */
export const MAX_COMMENT_TIME = 1e14;

export const ThreadId = z.string().regex(/^thread:[A-Za-z0-9_-]{6,64}$/);
export const CommentId = z.string().regex(/^comment:[A-Za-z0-9_-]{6,64}$/);

/**
 * A reference to a shape (comment anchors, votes, presentations): the same
 * pattern as the record schema's ShapeId, with an upper bound on length so
 * references stay small. Use this everywhere a shape id is referenced.
 */
export const MAX_SHAPE_ID_LENGTH = 256;
export const SHAPE_ID_PATTERN = /^shape:[A-Za-z0-9_-]{6,}$/;
export function isShapeIdRef(v: unknown): v is string {
  return typeof v === "string" && v.length <= MAX_SHAPE_ID_LENGTH && SHAPE_ID_PATTERN.test(v);
}
export const ShapeIdRef = z.string().max(MAX_SHAPE_ID_LENGTH).regex(SHAPE_ID_PATTERN);

const finite = z.number().finite();
const coord = finite.min(-1e7).max(1e7);
const time = z.number().int().min(0).max(MAX_COMMENT_TIME);

export const CommentAuthor = z.object({
  /** Random per-browser id; lets the UI offer "delete" on your own comments. Not proof of anything. */
  id: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/),
  name: z.string().min(1).max(64),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});
export type CommentAuthor = z.infer<typeof CommentAuthor>;

/** Raster images only (no SVG), base64 data URLs. */
export const CommentImage = z
  .string()
  .max(MAX_COMMENT_IMAGE)
  .regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/);

export const CommentThread = z.object({
  id: ThreadId,
  /** Page position. When anchored, the last known spot (used if the shape goes away). */
  x: coord,
  y: coord,
  /** Pinned to a shape: position inside its box, 0..1 of width and height. */
  anchor: z
    .object({ id: ShapeIdRef, nx: finite.min(-1).max(2), ny: finite.min(-1).max(2) })
    .nullable(),
  resolved: z.boolean(),
  author: CommentAuthor,
  createdAt: time,
});
export type CommentThread = z.infer<typeof CommentThread>;

export const CommentEntry = z.object({
  id: CommentId,
  threadId: ThreadId,
  text: z.string().max(MAX_COMMENT_TEXT),
  image: CommentImage.nullable(),
  author: CommentAuthor,
  createdAt: time,
});
export type CommentEntry = z.infer<typeof CommentEntry>;

export type CommentValue = ({ kind: "thread" } & CommentThread) | ({ kind: "comment" } & CommentEntry);

/** Validate one value from the comments map, keyed by `key`. Null for anything malformed. */
export function parseCommentValue(key: string, value: unknown): CommentValue | null {
  if (key.startsWith("thread:")) {
    const r = CommentThread.safeParse(value);
    return r.success && r.data.id === key ? { kind: "thread", ...r.data } : null;
  }
  if (key.startsWith("comment:")) {
    const r = CommentEntry.safeParse(value);
    return r.success && r.data.id === key && (r.data.text.trim() || r.data.image) ? { kind: "comment", ...r.data } : null;
  }
  return null;
}

/** Threads with their messages (oldest first), as loaded from the comments map. */
export type LoadedThread = CommentThread & { comments: CommentEntry[] };

/** Per-key parse cache for loadComments: reused while the stored value is the same object. */
export type CommentParseCache = Map<string, { raw: unknown; value: CommentValue | null }>;

/**
 * Read every thread and message from the comments map (or anything shaped like it).
 * Threads load first (sorted keys, MAX_COMMENT_THREADS), then only messages of a
 * loaded thread (sorted keys, MAX_COMMENT_ENTRIES), so a flood of messages can't
 * crowd threads out, and every peer keeps the same entries when over the caps.
 * Threads with no message left are dropped. Pass a cache to skip re-parsing values
 * that didn't change since the last call (it is pruned to the keys still present).
 */
export function loadComments(
  map: { keys(): Iterable<string>; get(key: string): unknown },
  cache?: CommentParseCache,
): LoadedThread[] {
  const seen = cache ? new Set<string>() : null;
  const parse = (key: string): CommentValue | null => {
    const raw = map.get(key);
    if (!cache) return parseCommentValue(key, raw);
    seen!.add(key);
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.value;
    const value = parseCommentValue(key, raw);
    cache.set(key, { raw, value });
    return value;
  };
  const threadKeys: string[] = [];
  const commentKeys: string[] = [];
  for (const key of map.keys()) {
    if (key.startsWith("thread:")) threadKeys.push(key);
    else if (key.startsWith("comment:")) commentKeys.push(key);
  }
  threadKeys.sort();
  commentKeys.sort();
  const threads = new Map<string, LoadedThread>();
  for (const key of threadKeys) {
    if (threads.size >= MAX_COMMENT_THREADS) break;
    const v = parse(key);
    if (v?.kind !== "thread") continue;
    const { kind: _k, ...t } = v;
    threads.set(t.id, { ...t, comments: [] });
  }
  let n = 0;
  for (const key of commentKeys) {
    if (n >= MAX_COMMENT_ENTRIES) break;
    // Cheap check before the full parse: messages of threads not loaded don't count.
    const tid = (map.get(key) as { threadId?: unknown } | null)?.threadId;
    if (typeof tid !== "string" || !threads.has(tid)) continue;
    const v = parse(key);
    if (v?.kind !== "comment") continue;
    const { kind: _k, ...c } = v;
    threads.get(c.threadId)!.comments.push(c);
    n++;
  }
  if (cache) for (const k of cache.keys()) if (!seen!.has(k)) cache.delete(k);
  const out: LoadedThread[] = [];
  for (const t of threads.values()) {
    if (!t.comments.length) continue;
    t.comments.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    out.push(t);
  }
  return out.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

/**
 * createdAt for a new reply: later than everything in its thread (so the opening
 * comment stays first), but never past MAX_COMMENT_TIME, so a thread a peer dated
 * far in the future can still be replied to (ties then sort by id).
 */
export function replyTime(t: { createdAt: number; comments: readonly { createdAt: number }[] }, now = Date.now()): number {
  let last = t.createdAt;
  for (const c of t.comments) if (c.createdAt > last) last = c.createdAt;
  return Math.min(MAX_COMMENT_TIME, Math.max(Math.round(now), last + 1));
}

export const createThreadId = () => `thread:${randomId()}`;
export const createCommentId = () => `comment:${randomId()}`;
