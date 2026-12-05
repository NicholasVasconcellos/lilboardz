/**
 * CommentStore: threads and messages in the board's Y.Doc (see COMMENTS_MAP in
 * @open-board/schema). Every value is validated before use. Writes use their
 * own origin, so comments never land on the shape undo stack.
 */
import * as Y from "yjs";
import {
  COMMENTS_MAP, MAX_COMMENT_ENTRIES, MAX_COMMENT_TEXT, createCommentId, createThreadId, parseCommentValue,
  type CommentAuthor, type CommentEntry, type CommentThread,
} from "@open-board/schema";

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

  private rebuild() {
    const threads = new Map<string, ThreadView>();
    const comments: CommentEntry[] = [];
    let n = 0;
    // Sorted keys: every peer keeps the same entries when over the cap.
    for (const key of [...this.map.keys()].sort()) {
      if (n >= MAX_COMMENT_ENTRIES) break;
      const v = parseCommentValue(key, this.map.get(key));
      if (!v) continue;
      n++;
      if (v.kind === "thread") {
        const { kind: _k, ...t } = v;
        threads.set(t.id, { ...t, comments: [] });
      } else {
        const { kind: _k, ...c } = v;
        comments.push(c);
      }
    }
    for (const c of comments) threads.get(c.threadId)?.comments.push(c);
    const out: ThreadView[] = [];
    for (const t of threads.values()) {
      // A thread with no messages left is not shown.
      if (!t.comments.length) continue;
      t.comments.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
      out.push(t);
    }
    out.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    this.threads = out;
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

  private patchThread(id: string, patch: Partial<Pick<CommentThread, "resolved" | "x" | "y" | "anchor">>) {
    const t = this.getThread(id);
    if (!t) return;
    const { comments: _c, ...base } = t;
    const next = { ...base, ...patch };
    if (parseCommentValue(id, next)) this.write(() => this.map.set(id, next));
  }

  setResolved(id: string, resolved: boolean) {
    this.patchThread(id, { resolved });
  }

  move(id: string, pos: { x: number; y: number; anchor: CommentThread["anchor"] }) {
    this.patchThread(id, pos);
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

/** A reply is always later than everything in its thread, so the opening comment stays first even within one millisecond. */
export function replyTime(t: { createdAt: number; comments: readonly { createdAt: number }[] }, now = Date.now()): number {
  return Math.max(now, t.createdAt + 1, ...t.comments.map((c) => c.createdAt + 1));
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

/** Split text into plain runs and @mentions of the given names (longest name wins). */
export function splitMentions(text: string, names: readonly string[]): Array<{ text: string; mention: boolean }> {
  const sorted = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  const out: Array<{ text: string; mention: boolean }> = [];
  let buf = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "@" && (i === 0 || /\s|[(\[]/.test(text[i - 1]!))) {
      const rest = text.slice(i + 1);
      const name = sorted.find((n) => rest.toLowerCase().startsWith(n.toLowerCase()));
      if (name) {
        if (buf) out.push({ text: buf, mention: false });
        buf = "";
        out.push({ text: text.slice(i, i + 1 + name.length), mention: true });
        i += 1 + name.length;
        continue;
      }
    }
    buf += text[i];
    i++;
  }
  if (buf) out.push({ text: buf, mention: false });
  return out;
}
