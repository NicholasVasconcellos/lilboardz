/**
 * BoardApi: the one surface both the direct MCP tools and code-mode scripts use.
 * Synchronous on purpose: a whole script runs against a staged copy of the doc and
 * commits as one change, or not at all.
 */
import { BoardStore, bounds, type ShapeInput, type ShapePatch, type Bounds } from './store.js';
import { BoardError } from '../errors.js';
import { MAX_COMMENTS, parseComments, SHAPE_TYPES, type ShapeRecord, type ShapeType } from '../schema.js';
import { randomId } from '@open-board/schema';

export interface Limits {
  /** Max created + updated shapes per call or script. */
  maxWrites: number;
  /** Max deleted shapes per call or script (descendants count). */
  maxDeletes: number;
  /** Max shapes returned by one find(). */
  maxFind: number;
}
export const DEFAULT_LIMITS: Limits = { maxWrites: 2000, maxDeletes: 200, maxFind: 500 };

/** Compact shape view: what the model usually needs, in few tokens. */
export interface ShapeSummary {
  id: string; type: string; x: number; y: number; w: number; h: number;
  text?: string; color?: string; parentId?: string; geo?: string; name?: string;
  locked?: true; link?: string; comments?: number;
}

export interface FindQuery {
  type?: ShapeType | ShapeType[];
  parentId?: string;
  /** Case-insensitive substring match on text, label or frame name. */
  text?: string;
  /** Only shapes intersecting this box. */
  within?: Bounds;
  ids?: string[];
  limit?: number;
  offset?: number;
}

export class BoardApi {
  writes = 0;
  deletes = 0;
  /** Set once a limit is hit. A poisoned run must never be committed, even if the caller caught the error. */
  poisoned = false;
  readonly changed = new Set<string>();
  constructor(readonly store: BoardStore, readonly readonly: boolean, readonly limits: Limits = DEFAULT_LIMITS) {}

  // ---------------- reads ----------------

  summary() {
    const shapes = this.store.shapes();
    const counts: Record<string, number> = {};
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of shapes) {
      counts[s.type] = (counts[s.type] ?? 0) + 1;
      const b = bounds(s);
      minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h);
    }
    const frames = shapes.filter((s) => s.type === 'frame').map((f) => ({
      id: f.id, name: String((f.props as Record<string, unknown>).name ?? ''), ...round(bounds(f)),
      children: this.store.children(f.id).length,
    }));
    return {
      shapeCount: shapes.length,
      counts,
      bounds: shapes.length ? round({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }) : null,
      frames: frames.slice(0, 100),
      framesTruncated: frames.length > 100,
    };
  }

  find(q: FindQuery = {}): { shapes: ShapeSummary[]; total: number; nextOffset: number | null } {
    const types = q.type ? new Set(Array.isArray(q.type) ? q.type : [q.type]) : null;
    if (types) for (const t of types) if (!SHAPE_TYPES.includes(t)) throw new BoardError('invalid_input', `unknown type ${t}`);
    const ids = q.ids ? new Set(q.ids) : null;
    const needle = q.text?.toLowerCase();
    const limit = Math.min(Math.max(1, q.limit ?? 100), this.limits.maxFind);
    const offset = Math.max(0, q.offset ?? 0);
    const hits = this.store.shapes().filter((s) => {
      if (types && !types.has(s.type as ShapeType)) return false;
      if (ids && !ids.has(s.id)) return false;
      if (q.parentId && s.parentId !== q.parentId) return false;
      if (needle && !searchText(s).toLowerCase().includes(needle)) return false;
      if (q.within && !intersects(bounds(s), q.within)) return false;
      return true;
    });
    const page = hits.slice(offset, offset + limit).map(summarize);
    return { shapes: page, total: hits.length, nextOffset: offset + limit < hits.length ? offset + limit : null };
  }

  get(id: string): ShapeRecord {
    const s = this.store.get(id);
    if (!s) throw new BoardError('not_found', `${id} not found`);
    return s;
  }

  /** Arrows with resolved endpoints, optionally only those touching one shape. */
  connections(shapeId?: string) {
    const byArrow = new Map<string, { id: string; from?: string; to?: string; label?: string }>();
    for (const b of this.store.bindings()) {
      const arrowId = String(b.fromId);
      const e = byArrow.get(arrowId) ?? { id: arrowId };
      if (b.terminal === 'start') e.from = String(b.toId); else e.to = String(b.toId);
      byArrow.set(arrowId, e);
    }
    for (const e of byArrow.values()) {
      const a = this.store.get(e.id);
      const label = a ? String((a.props as Record<string, unknown>).text ?? '') : '';
      if (label) e.label = label;
    }
    let out = [...byArrow.values()];
    if (shapeId) out = out.filter((e) => e.from === shapeId || e.to === shapeId);
    return out.slice(0, this.limits.maxFind);
  }

  // ---------------- writes ----------------

  create(input: ShapeInput | ShapeInput[]): string[] {
    const list = Array.isArray(input) ? input : [input];
    this.spend(list.length);
    return list.map((i) => { const s = this.store.create(i); this.changed.add(s.id); return s.id; });
  }

  update(patch: ShapePatch | ShapePatch[]): string[] {
    const list = Array.isArray(patch) ? patch : [patch];
    this.spend(list.length);
    return list.map((p) => { this.store.update(p); this.changed.add(p.id); return p.id; });
  }

  remove(ids: string | string[]): string[] {
    this.assertWritable();
    const list = (Array.isArray(ids) ? ids : [ids]).map(String);
    const doomed = this.store.collectDeletion(list);
    if (this.deletes + doomed.length > this.limits.maxDeletes) {
      this.poisoned = true;
      throw new BoardError('limit_exceeded', `more than ${this.limits.maxDeletes} deletions in one call; split the work or ask the user`);
    }
    this.store.delete(doomed);
    this.deletes += doomed.length;
    for (const id of doomed) this.changed.add(id);
    return doomed;
  }

  connect(fromId: string, toId: string, props: Record<string, unknown> = {}): string {
    this.spend(1);
    const a = this.store.connect(fromId, toId, props);
    this.changed.add(a.id);
    return a.id;
  }

  /** Comments on a shape, oldest first. Comment text is user content. */
  comments(id: string): Array<{ id: string; text: string; author: string; at: string }> {
    return parseComments(this.get(id).meta).map((c) => ({ id: c.id, text: c.text, author: c.author, at: new Date(c.at).toISOString() }));
  }

  /** Add a comment to a shape; returns the comment id. */
  comment(id: string, text: string, author = 'AI agent'): string {
    this.spend(1);
    const t = String(text ?? '').trim();
    if (!t) throw new BoardError('invalid_input', 'comment text is empty');
    if (t.length > 2000) throw new BoardError('invalid_input', 'comments are limited to 2000 characters');
    const list = parseComments(this.get(id).meta);
    if (list.length >= MAX_COMMENTS) throw new BoardError('limit_exceeded', `max ${MAX_COMMENTS} comments per shape`);
    const c = { id: randomId(), text: t, author: String(author).slice(0, 80), at: Date.now() };
    this.store.setComments(id, [...list, c]);
    this.changed.add(id);
    return c.id;
  }

  /** Delete one comment from a shape. */
  uncomment(id: string, commentId: string): boolean {
    this.spend(1);
    const list = parseComments(this.get(id).meta);
    const next = list.filter((c) => c.id !== commentId);
    if (next.length === list.length) throw new BoardError('not_found', `comment ${commentId} not found on ${id}`);
    this.store.setComments(id, next);
    this.changed.add(id);
    return true;
  }

  /** Bulk-create stickies in a grid. One sticky per text. */
  stickies(texts: string[], opts: { x?: number; y?: number; cols?: number; gap?: number; color?: string; parentId?: string } = {}): string[] {
    if (!Array.isArray(texts)) throw new BoardError('invalid_input', 'texts must be an array of strings');
    const cols = Math.max(1, Math.min(50, opts.cols ?? Math.ceil(Math.sqrt(texts.length))));
    const gap = opts.gap ?? 20, size = 200;
    return this.create(texts.map((t, i) => ({
      type: 'sticky' as const,
      x: (opts.x ?? 0) + (i % cols) * (size + gap),
      y: (opts.y ?? 0) + Math.floor(i / cols) * (size + gap),
      parentId: opts.parentId,
      props: { text: String(t), ...(opts.color ? { color: opts.color } : {}) },
    })));
  }

  /** Move shapes into a tidy grid, keeping their order. */
  arrange(ids: string[], opts: { x?: number; y?: number; cols?: number; gap?: number } = {}): string[] {
    const shapes = ids.map((id) => this.get(id));
    const cols = Math.max(1, Math.min(100, opts.cols ?? Math.ceil(Math.sqrt(shapes.length))));
    const gap = opts.gap ?? 20;
    const cellW = Math.max(...shapes.map((s) => bounds(s).w), 1) + gap;
    const cellH = Math.max(...shapes.map((s) => bounds(s).h), 1) + gap;
    const x0 = opts.x ?? Math.min(...shapes.map((s) => s.x)), y0 = opts.y ?? Math.min(...shapes.map((s) => s.y));
    return this.update(shapes.map((s, i) => ({ id: s.id, x: x0 + (i % cols) * cellW, y: y0 + Math.floor(i / cols) * cellH })));
  }

  private assertWritable() {
    if (this.readonly) throw new BoardError('forbidden', 'this call is read-only');
  }
  private spend(n: number) {
    this.assertWritable();
    if (this.writes + n > this.limits.maxWrites) {
      this.poisoned = true;
      throw new BoardError('limit_exceeded', `more than ${this.limits.maxWrites} writes in one call`);
    }
    this.writes += n;
  }
}

export function summarize(s: ShapeRecord): ShapeSummary {
  const p = s.props as Record<string, unknown>;
  const b = round(bounds(s));
  const o: ShapeSummary = { id: s.id, type: s.type, ...b };
  const text = String(p.text ?? '');
  if (text) o.text = text.length > 280 ? text.slice(0, 280) + '…' : text;
  if (typeof p.color === 'string') o.color = p.color;
  if (typeof p.geo === 'string') o.geo = p.geo;
  if (s.type === 'frame') o.name = String(p.name ?? '');
  if (!s.parentId.startsWith('page:')) o.parentId = s.parentId;
  if (s.isLocked) o.locked = true;
  if (typeof p.link === 'string' && p.link) o.link = p.link;
  const n = parseComments(s.meta).length;
  if (n) o.comments = n;
  return o;
}

function searchText(s: ShapeRecord): string {
  const p = s.props as Record<string, unknown>;
  return [p.text, p.name].filter((v) => typeof v === 'string').join(' ');
}
function intersects(a: Bounds, b: Bounds) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}
function round(b: Bounds): Bounds {
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
}
