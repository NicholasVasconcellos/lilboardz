/**
 * BoardApi: the one surface both the direct MCP tools and code-mode scripts use.
 * Synchronous on purpose: a whole script runs against a staged copy of the doc and
 * commits as one change, or not at all.
 */
import { BoardStore, bounds, type BoardInfo, type ShapeInput, type ShapePatch, type Bounds } from './store.js';
import { BoardError } from '../errors.js';
import { MAX_COMMENTS, parseComments, SHAPE_TYPES, createShapeId, type ShapeRecord, type ShapeType } from '../schema.js';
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
  locked?: true; groupId?: string; link?: string; comments?: number;
}

export type AlignKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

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

/** Marker in `changed` for a board name/icon change (not a record id). */
export const BOARD_META_ID = 'board:meta';
export type NextDir = 'top' | 'right' | 'bottom' | 'left';
const NEXT_STEP: Record<string, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
/** Same gap the app's quick-create uses. */
const NEXT_GAP = 80;
const overlaps = (a: Bounds, b: Bounds) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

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
      ...this.store.info(),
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

  /** Board name and icon. */
  info(): BoardInfo {
    return this.store.info();
  }

  // ---------------- writes ----------------

  /** Rename the board and/or set its icon ("" removes the icon). */
  setInfo(patch: { name?: string; icon?: string }): BoardInfo {
    this.spend(1);
    if (this.store.setInfo(patch ?? {})) this.changed.add(BOARD_META_ID);
    return this.store.info();
  }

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

  /** Flip arrows' direction by swapping their start and end heads (same as the app's Reverse button). */
  reverse(ids: string | string[]): string[] {
    const list = (Array.isArray(ids) ? ids : [ids]).map(String);
    const arrows = list.map((id) => this.get(id));
    for (const a of arrows) if (a.type !== 'arrow') throw new BoardError('invalid_input', `${a.id} is not an arrow`);
    return this.update(arrows.map((a) => {
      const p = a.props as Record<string, unknown>;
      return { id: a.id, props: { arrowheadStart: p.arrowheadEnd, arrowheadEnd: p.arrowheadStart } };
    }));
  }

  /**
   * Add a copy of a sticky or shape beside it, joined by a bound arrow (the app's hover dots).
   * Skips over occupied spots in that direction. Returns the new shape and arrow ids.
   */
  next(fromId: string, dir: NextDir, opts: { text?: string; props?: Record<string, unknown>; arrow?: Record<string, unknown> } = {}): { id: string; arrow: string } {
    const src = this.get(String(fromId));
    if (src.type !== 'sticky' && src.type !== 'geo') throw new BoardError('invalid_input', 'next() works on stickies and geo shapes');
    const step = NEXT_STEP[dir];
    if (!step) throw new BoardError('invalid_input', "dir must be 'top', 'right', 'bottom' or 'left'");
    const b = bounds(src);
    const dx = step[0] * (b.w + NEXT_GAP), dy = step[1] * (b.h + NEXT_GAP);
    let box = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h };
    for (let i = 0; i < 10; i++) {
      const blocked = this.store.shapes().some((o) => o.id !== src.id && o.type !== 'arrow' && o.type !== 'frame' && overlaps(bounds(o), box));
      if (!blocked) break;
      box = { ...box, x: box.x + dx, y: box.y + dy };
    }
    const props = { ...(src.props as Record<string, unknown>), text: opts.text ?? '', ...(opts.props ?? {}) };
    const parentId = src.parentId.startsWith('page:') ? undefined : src.parentId;
    const [id] = this.create({ type: src.type, x: box.x, y: box.y, parentId, props });
    const arrow = this.connect(src.id, id!, opts.arrow ?? {});
    return { id: id!, arrow };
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

  // ---------------- organize (same results as the app's right-click menu) ----------------

  /** Group shapes so the app selects and moves them together. Returns the group id. */
  group(ids: string[]): string {
    const list = this.uniqueIds(ids, 2);
    const groupId = createShapeId().slice('shape:'.length);
    this.update(list.map((id) => ({ id, meta: { groupId } })));
    return groupId;
  }

  /** Remove shapes from their groups. */
  ungroup(ids: string[]): string[] {
    return this.update(this.uniqueIds(ids, 1).map((id) => ({ id, meta: { groupId: null } })));
  }

  /** Every shape in the same group as each id (ids included). */
  groupMembers(ids: string[]): string[] {
    const groups = new Set(ids.map((id) => groupOf(this.get(id))).filter((g): g is string => !!g));
    const out = new Set(ids);
    if (groups.size) for (const s of this.store.shapes()) { const g = groupOf(s); if (g && groups.has(g)) out.add(s.id); }
    return [...out];
  }

  lock(ids: string[], locked = true): string[] {
    const todo = this.uniqueIds(ids, 1).filter((id) => this.get(id).isLocked !== locked);
    return todo.length ? this.update(todo.map((id) => ({ id, isLocked: locked }))) : [];
  }

  /** Line shapes up along one edge or center of their combined bounds. */
  align(ids: string[], kind: AlignKind): string[] {
    const shapes = this.uniqueIds(ids, 2).map((id) => this.get(id));
    const all = union(shapes.map(bounds));
    return this.update(shapes.map((s) => {
      const b = bounds(s);
      let dx = 0, dy = 0;
      switch (kind) {
        case 'left': dx = all.x - b.x; break;
        case 'center': dx = all.x + all.w / 2 - (b.x + b.w / 2); break;
        case 'right': dx = all.x + all.w - (b.x + b.w); break;
        case 'top': dy = all.y - b.y; break;
        case 'middle': dy = all.y + all.h / 2 - (b.y + b.h / 2); break;
        case 'bottom': dy = all.y + all.h - (b.y + b.h); break;
        default: throw new BoardError('invalid_input', `unknown align ${String(kind)}`);
      }
      return { id: s.id, x: s.x + dx, y: s.y + dy };
    }));
  }

  /** Equal gaps between shapes along x or y; the outermost two stay put. */
  distribute(ids: string[], axis: 'x' | 'y'): string[] {
    if (axis !== 'x' && axis !== 'y') throw new BoardError('invalid_input', 'axis must be x or y');
    const items = this.uniqueIds(ids, 3).map((id) => { const s = this.get(id); return { s, b: bounds(s) }; });
    const pos = (b: Bounds) => (axis === 'x' ? b.x : b.y);
    const len = (b: Bounds) => (axis === 'x' ? b.w : b.h);
    items.sort((p, q) => pos(p.b) + len(p.b) / 2 - (pos(q.b) + len(q.b) / 2));
    const first = items[0]!.b, last = items[items.length - 1]!.b;
    const gap = (pos(last) + len(last) - pos(first) - items.reduce((a, i) => a + len(i.b), 0)) / (items.length - 1);
    let cursor = pos(first);
    const patches = items.map(({ s, b }) => {
      const d = cursor - pos(b);
      cursor += len(b) + gap;
      return axis === 'x' ? { id: s.id, x: s.x + d } : { id: s.id, y: s.y + d };
    });
    return this.update(patches);
  }

  /** Put a new frame around shapes and move them into it. Returns the frame id. */
  frame(ids: string[], opts: { name?: string; padding?: number } = {}): string {
    const shapes = this.uniqueIds(ids, 1).map((id) => this.get(id)).filter((s) => s.type !== 'frame');
    if (!shapes.length) throw new BoardError('invalid_input', 'no non-frame shapes to wrap');
    const pad = Math.max(0, Math.min(1000, opts.padding ?? 40));
    const b = union(shapes.map(bounds));
    const [frameId] = this.create({
      type: 'frame', x: b.x - pad, y: b.y - pad,
      props: { name: String(opts.name ?? 'Frame').slice(0, 200), w: Math.max(1, b.w + pad * 2), h: Math.max(1, b.h + pad * 2) },
    });
    const inSet = new Set(shapes.map((s) => s.id));
    this.update(shapes.filter((s) => !inSet.has(s.parentId)).map((s) => ({ id: s.id, parentId: frameId! })));
    return frameId!;
  }

  private uniqueIds(ids: string[], min: number): string[] {
    if (!Array.isArray(ids)) throw new BoardError('invalid_input', 'ids must be an array');
    const list = [...new Set(ids.map(String))];
    if (list.length < min) throw new BoardError('invalid_input', `needs at least ${min} shape${min > 1 ? 's' : ''}`);
    for (const id of list) this.get(id);
    return list;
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
  const g = groupOf(s);
  if (g) o.groupId = g;
  if (typeof p.link === 'string' && p.link) o.link = p.link;
  const n = parseComments(s.meta).length;
  if (n) o.comments = n;
  return o;
}

function groupOf(s: ShapeRecord): string | null {
  const g = (s.meta as Record<string, unknown> | undefined)?.groupId;
  return typeof g === 'string' && g ? g : null;
}
function union(list: Bounds[]): Bounds {
  const x0 = Math.min(...list.map((b) => b.x)), y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w)), y1 = Math.max(...list.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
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
