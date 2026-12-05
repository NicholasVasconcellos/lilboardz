/**
 * Comment threads in the board doc (layout: COMMENTS_MAP in @open-board/schema).
 * Values are validated with the shared schema on read and before every write.
 */
import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import {
  COMMENTS_MAP, MAX_COMMENT_TEXT, createCommentId, createThreadId, loadComments, parseCommentValue, replyTime,
  type CommentAuthor, type CommentEntry, type CommentParseCache, type CommentThread,
} from '@open-board/schema';
import { BoardError } from '../errors.js';

export interface CommentView { id: string; author: string; text: string; hasImage?: true; createdAt: string }
export interface ThreadView {
  id: string; x: number; y: number; shapeId?: string; resolved: boolean; author: string; createdAt: string;
  comments: CommentView[];
}
export interface CommentQuery { status?: 'open' | 'resolved' | 'all'; shapeId?: string; text?: string; limit?: number; offset?: number }

const AGENT_COLOR = '#7c3aed';

/** Stable, non-reversible author for an MCP principal. */
export function agentAuthor(userId: string, name = 'AI assistant'): CommentAuthor {
  return { id: 'agent-' + createHash('sha256').update('open-board:author:' + userId).digest('hex').slice(0, 16), name, color: AGENT_COLOR };
}

type Thread = CommentThread & { comments: CommentEntry[] };

export class CommentsStore {
  readonly map: Y.Map<unknown>;
  constructor(readonly doc: Y.Doc) { this.map = doc.getMap(COMMENTS_MAP); }

  /** Parsed values per key, so repeated reads (and big images) aren't validated again unless they changed. */
  private cache: CommentParseCache = new Map();

  /** Threads first (own cap), then only messages of loaded threads (own cap); see loadComments. */
  threads(): Thread[] {
    return loadComments(this.map, this.cache);
  }

  thread(id: string): Thread {
    const t = this.threads().find((x) => x.id === id);
    if (!t) throw new BoardError('not_found', `${id} not found`);
    return t;
  }

  private put(key: string, value: CommentThread | CommentEntry) {
    if (!parseCommentValue(key, value)) throw new BoardError('invalid_input', 'invalid comment');
    this.map.set(key, value);
  }

  createThread(pos: Pick<CommentThread, 'x' | 'y' | 'anchor'>, author: CommentAuthor, text: string): { threadId: string; commentId: string } {
    const body = cleanText(text);
    const now = Date.now();
    const thread: CommentThread = { id: createThreadId(), ...pos, resolved: false, author, createdAt: now };
    const first: CommentEntry = { id: createCommentId(), threadId: thread.id, text: body, image: null, author, createdAt: now };
    // Validate both before writing either, so a bad anchor can't leave an empty thread behind.
    if (!parseCommentValue(thread.id, thread) || !parseCommentValue(first.id, first)) throw new BoardError('invalid_input', 'invalid comment');
    this.doc.transact(() => {
      this.map.set(thread.id, thread);
      this.map.set(first.id, first);
    });
    return { threadId: thread.id, commentId: first.id };
  }

  reply(threadId: string, author: CommentAuthor, text: string): string {
    const t = this.thread(threadId);
    // Later than everything in the thread (opening comment stays first), clamped to the schema's max time.
    const createdAt = replyTime(t);
    const c: CommentEntry = { id: createCommentId(), threadId, text: cleanText(text), image: null, author, createdAt };
    this.put(c.id, c);
    return c.id;
  }

  setResolved(threadId: string, resolved: boolean) {
    const { comments: _c, ...t } = this.thread(threadId);
    this.put(threadId, { ...t, resolved });
  }

  /** Move a thread's pin. Only its author may (`authorId`); others get `forbidden`. */
  move(threadId: string, authorId: string, pos: Pick<CommentThread, 'x' | 'y' | 'anchor'>) {
    const { comments: _c, ...t } = this.thread(threadId);
    if (t.author.id !== authorId) throw new BoardError('forbidden', 'only the author can move this comment');
    this.put(threadId, { ...t, x: pos.x, y: pos.y, anchor: pos.anchor });
  }

  /** Delete a thread (with replies) or one reply. Deleting a thread's first comment deletes the thread. Returns deleted keys. */
  delete(id: string): string[] {
    if (id.startsWith('thread:')) {
      this.thread(id);
      const keys = [id];
      this.map.forEach((v, k) => { if (k.startsWith('comment:') && (v as { threadId?: unknown } | null)?.threadId === id) keys.push(k); });
      for (const k of keys) this.map.delete(k);
      return keys;
    }
    const t = this.threads().find((x) => x.comments.some((c) => c.id === id));
    if (!t) throw new BoardError('not_found', `${id} not found`);
    if (t.comments[0]!.id === id) return this.delete(t.id);
    this.map.delete(id);
    return [id];
  }
}

function cleanText(text: unknown): string {
  if (typeof text !== 'string') throw new BoardError('invalid_input', 'text must be a string');
  const t = text.trim();
  if (!t) throw new BoardError('invalid_input', 'text is empty');
  if (t.length > MAX_COMMENT_TEXT) throw new BoardError('invalid_input', `text is over ${MAX_COMMENT_TEXT} characters`);
  return t;
}

export function viewThread(t: Thread, maxText = 1000): ThreadView {
  const clip = (s: string) => (s.length > maxText ? s.slice(0, maxText) + '…' : s);
  return {
    id: t.id, x: Math.round(t.x), y: Math.round(t.y), ...(t.anchor ? { shapeId: t.anchor.id } : {}),
    resolved: t.resolved, author: t.author.name, createdAt: new Date(t.createdAt).toISOString(),
    comments: t.comments.map((c) => ({
      id: c.id, author: c.author.name, text: clip(c.text), ...(c.image ? { hasImage: true as const } : {}),
      createdAt: new Date(c.createdAt).toISOString(),
    })),
  };
}
