/**
 * CommentStore: threads and messages in the board's Y.Doc (see COMMENTS_MAP in
 * @open-board/schema). Every value is validated before use. Writes use their
 * own origin, so comments never land on the shape undo stack.
 */
import * as Y from "yjs";
import {
  COMMENTS_MAP, MAX_COMMENT_TEXT, createCommentId, createThreadId, loadComments, parseCommentValue, replyTime,
  type CommentAuthor, type CommentEntry, type CommentParseCache, type CommentThread,
} from "@open-board/schema";

export { replyTime };

export const COMMENT_ORIGIN = Symbol("open-board-comment");

export interface ThreadView extends CommentThread {
  /** Oldest first. The first one opened the thread. */
  comments: CommentEntry[];
}

export class CommentStore {
  readonly map: Y.Map<unknown>;
  private threads: ThreadView[] = [];
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(readonly doc: Y.Doc) {
    this.map = doc.getMap(COMMENTS_MAP);
    this.rebuild();
    this.map.observe(this.onChange);
  }

  destroy() {
    this.map.unobserve(this.onChange);
    this.listeners.clear();
  }

  private onChange = () => {
    this.rebuild();
    for (const l of this.listeners) l();
  };

  /** Parsed value per key; only keys whose stored value changed are parsed again. */
  private cache: CommentParseCache = new Map();

  private rebuild() {
    this.threads = loadComments(this.map, this.cache);
    this.version++;
  }

  // ---------- reads (stable references between changes, for useSyncExternalStore) ----------
  getThreads = (): readonly ThreadView[] => this.threads;
  getVersion = () => this.version;
  getThread(id: string): ThreadView | undefined {
    return this.threads.find((t) => t.id === id);
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  // ---------- writes ----------
  private write(fn: () => void) {
    this.doc.transact(fn, COMMENT_ORIGIN);
  }

  createThread(
    pos: { x: number; y: number; anchor: CommentThread["anchor"] },
    author: CommentAuthor,
    text: string,
    image: string | null = null,
  ): string | null {
    const body = text.trim().slice(0, MAX_COMMENT_TEXT);
    if (!body && !image) return null;
    const now = Date.now();
    const thread: CommentThread = { id: createThreadId(), x: pos.x, y: pos.y, anchor: pos.anchor, resolved: false, author, createdAt: now };
    const first: CommentEntry = { id: createCommentId(), threadId: thread.id, text: body, image, author, createdAt: now };
    if (!parseCommentValue(thread.id, thread) || !parseCommentValue(first.id, first)) return null;
    this.write(() => {
      this.map.set(thread.id, thread);
      this.map.set(first.id, first);
    });
    return thread.id;
  }

  reply(threadId: string, author: CommentAuthor, text: string, image: string | null = null): string | null {
    const t = this.getThread(threadId);
    if (!t) return null;
    const body = text.trim().slice(0, MAX_COMMENT_TEXT);
    const c: CommentEntry = { id: createCommentId(), threadId, text: body, image, author, createdAt: replyTime(t) };
    if (!parseCommentValue(c.id, c)) return null;
    this.write(() => this.map.set(c.id, c));
    return c.id;
  }

  /** Writes the patched thread if it still parses. True if written. */
  private patchThread(id: string, patch: Partial<Pick<CommentThread, "resolved" | "x" | "y" | "anchor">>): boolean {
    const t = this.getThread(id);
    if (!t) return false;
    const { comments: _c, ...base } = t;
    const next = { ...base, ...patch };
    if (!parseCommentValue(id, next)) return false;
    this.write(() => this.map.set(id, next));
    return true;
  }

  setResolved(id: string, resolved: boolean) {
    this.patchThread(id, { resolved });
  }

  /**
   * Move a thread's pin. Only its author may (a local write rule, like delete:
   * author ids can't be verified between peers). False if the thread is gone,
   * `authorId` isn't its author, nothing changed, or the position is invalid.
   */
  move(id: string, authorId: string, pos: { x: number; y: number; anchor: CommentThread["anchor"] }): boolean {
    const t = this.getThread(id);
    if (!t || t.author.id !== authorId) return false;
    const a = t.anchor, b = pos.anchor;
    const sameAnchor = a === b || (!!a && !!b && a.id === b.id && a.nx === b.nx && a.ny === b.ny);
    if (t.x === pos.x && t.y === pos.y && sameAnchor) return false;
    return this.patchThread(id, { x: pos.x, y: pos.y, anchor: pos.anchor });
  }

  deleteComment(commentId: string) {
    const t = this.threads.find((th) => th.comments.some((c) => c.id === commentId));
    if (!t) return;
    // Deleting the opening message deletes the whole thread.
    if (t.comments[0]!.id === commentId) return this.deleteThread(t.id);
    this.write(() => this.map.delete(commentId));
  }

  deleteThread(id: string) {
    const t = this.getThread(id);
    this.write(() => {
      for (const c of t?.comments ?? []) this.map.delete(c.id);
      // Also any replies this client left out (over the cap or malformed).
      for (const [key, v] of this.map) {
        if (key.startsWith("comment:") && (v as { threadId?: unknown } | null)?.threadId === id) this.map.delete(key);
      }
      this.map.delete(id);
    });
  }
}

// ---------- local author ----------
const AUTHOR_KEY = "open-board:author-id";

/** Random per-browser author id (saved in localStorage). */
export function localAuthorId(): string {
  try {
    const v = localStorage.getItem(AUTHOR_KEY);
    if (v && /^[A-Za-z0-9_-]{6,64}$/.test(v)) return v;
  } catch {
    /* private mode */
  }
  const id = createThreadId().slice("thread:".length);
  try {
    localStorage.setItem(AUTHOR_KEY, id);
  } catch {
    /* private mode */
  }
  return id;
}

/** Names splitMentions looks for at most, and their longest length. */
export const MAX_MENTION_NAMES = 50;
export const MAX_MENTION_NAME = 64;

/**
 * Split text into plain runs and @mentions of the given names (longest name wins).
 * Names are capped (MAX_MENTION_NAMES, each at most MAX_MENTION_NAME long) and looked
 * up in a set, one slice per distinct name length, so the cost stays linear in the text.
 */
export function splitMentions(text: string, names: readonly string[]): Array<{ text: string; mention: boolean }> {
  const set = new Set<string>();
  for (const n of names) {
    if (set.size >= MAX_MENTION_NAMES) break;
    if (n && n.length <= MAX_MENTION_NAME) set.add(n.toLowerCase());
  }
  // Lengths of the original names (what gets sliced from the text), longest first.
  const lengths = [...new Set(names.filter((n) => n && n.length <= MAX_MENTION_NAME && set.has(n.toLowerCase())).map((n) => n.length))]
    .sort((a, b) => b - a);
  const out: Array<{ text: string; mention: boolean }> = [];
  let start = 0; // start of the current plain run
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) !== 64 /* @ */) continue;
    if (i > 0 && !/\s|[(\[]/.test(text[i - 1]!)) continue;
    const len = lengths.find((l) => i + 1 + l <= text.length && set.has(text.slice(i + 1, i + 1 + l).toLowerCase()));
    if (len === undefined) continue;
    if (i > start) out.push({ text: text.slice(start, i), mention: false });
    out.push({ text: text.slice(i, i + 1 + len), mention: true });
    start = i + 1 + len;
    i = start - 1;
  }
  if (start < text.length) out.push({ text: text.slice(start), mention: false });
  return out;
}
