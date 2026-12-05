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
/** Comment entries (threads + messages) this client loads at most. */
export const MAX_COMMENT_ENTRIES = 5000;

export const ThreadId = z.string().regex(/^thread:[A-Za-z0-9_-]{6,64}$/);
export const CommentId = z.string().regex(/^comment:[A-Za-z0-9_-]{6,64}$/);

const finite = z.number().finite();
const coord = finite.min(-1e7).max(1e7);
const time = z.number().int().min(0).max(1e14);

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
    .object({ id: z.string().regex(/^shape:[A-Za-z0-9_-]{6,64}$/), nx: finite.min(-1).max(2), ny: finite.min(-1).max(2) })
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

export const createThreadId = () => `thread:${randomId()}`;
export const createCommentId = () => `comment:${randomId()}`;
