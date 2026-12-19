/**
 * Typed read/write access to one board's Y.Doc, in the app's layout:
 * doc.getMap('records'): id -> Y.Map of flat record fields; props and meta are whole JSON values.
 * Remote records are validated with the shared schema before use; invalid ones are skipped.
 * Writes run in a Yjs transaction tagged with an origin naming the actor.
 */
import * as Y from 'yjs';
import { CONNECTION_SIDES, facingSide, getTheme, isThemeId, MAX_TOTAL_SVG_BYTES, parseStyleDefaults, SIDE_ANCHORS, STYLE_DEFAULTS_META_KEY, THEME_META_KEY, THEMES, type ConnectionSide, type StyleDefaults } from '@open-board/schema';
import { generateKeyBetween } from 'fractional-indexing';
import {
  BOARD_ICONS, DEFAULT_PAGE, MAX_BOARD_NAME, META_KEY, parseBoardIcon, parseBoardName, MAX_SHAPES_PER_BOARD, MAX_TOTAL_POINTS, Meta, ParentId, RECORDS_KEY, SHAPE_TYPES, WORLD_LIMIT,
  BindingRecord, createBindingId, createShapeId, parsePartialProps, parseProps, parseRecord, validateRecord,
  type ShapeRecord, type ShapeType,
} from '../schema.js';
import { BoardError } from '../errors.js';
import { PRIVATE_META_KEY } from '@open-board/schema/collab';

export interface Bounds { x: number; y: number; w: number; h: number }

export interface ShapeInput {
  type: ShapeType;
  x?: number; y?: number;
  parentId?: string;
  rotation?: number; opacity?: number; isLocked?: boolean;
  props?: Record<string, unknown>;
  meta?: Record<string, unknown>;
}
export interface ShapePatch {
  id: string;
  x?: number; y?: number;
  parentId?: string;
  rotation?: number; opacity?: number; isLocked?: boolean;
  props?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  order?: 'front' | 'back';
}
/** Board-level fields shown in the app's top bar. */
export interface BoardInfo { name: string; icon: string }

export interface Binding { id: string; fromId: string; toId: string; terminal: 'start' | 'end'; normalizedAnchor: { x: number; y: number }; isPrecise: boolean }

const Coord = { min: -WORLD_LIMIT, max: WORLD_LIMIT };

export class BoardStore {
  readonly records: Y.Map<Y.Map<unknown>>;
  readonly meta: Y.Map<unknown>;
  /** Per-instance cache; rebuilt lazily after writes. Instances live for one call. */
  private cache?: { shapes: ShapeRecord[]; byId: Map<string, ShapeRecord>; byParent: Map<string, ShapeRecord[]>; pos: Map<string, number> };

  /**
   * Set while the board is in private mode: every shape this store creates gets meta.private = tag,
   * so the app hides it from others until reveal. Overrides any `private` key in the input meta.
   */
  privateTag?: { session: string; key: string };

  constructor(readonly doc: Y.Doc, readonly origin: unknown = 'mcp') {
    this.records = doc.getMap(RECORDS_KEY);
    this.meta = doc.getMap(META_KEY);
  }

  // ---------- board info ----------

  info(): BoardInfo {
    return { name: parseBoardName(this.meta.get('name')), icon: parseBoardIcon(this.meta.get('icon')) };
  }

  /** Change the board name and/or icon. icon "" removes it. Returns true if anything changed. */
  setInfo(patch: { name?: unknown; icon?: unknown }): boolean {
    const cur = this.info();
    let name = cur.name, icon = cur.icon;
    if (patch.name !== undefined) {
      if (typeof patch.name !== 'string') throw new BoardError('invalid_input', 'name must be a string');
      name = patch.name.trim();
      if (name.length > MAX_BOARD_NAME) throw new BoardError('invalid_input', `name is limited to ${MAX_BOARD_NAME} characters`);
    }
    if (patch.icon !== undefined) {
      // Ids are canonical; emoji from older clients are accepted and stored as their id.
      const next = patch.icon === '' ? '' : parseBoardIcon(patch.icon);
      if (patch.icon !== '' && !next) throw new BoardError('invalid_input', `icon must be "" or one of: ${BOARD_ICONS.join(' ')}`);
      icon = next;
    }
    if (name === cur.name && icon === cur.icon) return false;
    this.transact(() => {
      if (name !== cur.name) this.meta.set('name', name);
      if (icon !== cur.icon) {
        if (icon) this.meta.set('icon', icon); else this.meta.delete('icon');
      }
    });
    return true;
  }

  /** Board theme id (unknown or missing ids resolve to the default theme). */
  themeId(): string {
    return getTheme(this.meta.get(THEME_META_KEY)).id;
  }

  /** Set the board theme. Returns true if it changed. */
  setThemeId(id: string): boolean {
    if (!isThemeId(id)) throw new BoardError('invalid_input', `unknown theme "${id}"; use one of: ${THEMES.map((t) => t.id).join(', ')}`);
    if (this.meta.get(THEME_META_KEY) === id) return false;
    this.transact(() => this.meta.set(THEME_META_KEY, id));
    return true;
  }

  /** Board default styles for new shapes (validated; bad stored values read as {}). */
  styleDefaults(): StyleDefaults {
    return parseStyleDefaults(this.meta.get(STYLE_DEFAULTS_META_KEY));
  }

  /** Replace the board's default styles; empty removes them. Returns true if it changed. */
  setStyleDefaults(next: StyleDefaults): boolean {
    const v = parseStyleDefaults(next);
    const empty = Object.keys(v).length === 0;
    const cur = this.meta.get(STYLE_DEFAULTS_META_KEY);
    if (empty ? cur === undefined : JSON.stringify(cur) === JSON.stringify(v)) return false;
    this.transact(() => {
      if (empty) this.meta.delete(STYLE_DEFAULTS_META_KEY);
      else this.meta.set(STYLE_DEFAULTS_META_KEY, v);
    });
    return true;
  }

  transact<T>(fn: () => T): T {
    let out!: T;
    this.doc.transact(() => { out = fn(); }, this.origin);
    return out;
  }

  // ---------- reads ----------

  private load() {
    if (this.cache) return this.cache;
    const shapes: ShapeRecord[] = [];
    this.records.forEach((m, id) => {
      if (!id.startsWith('shape:') || !(m instanceof Y.Map)) return;
      const r = parseRecord({ id, ...m.toJSON() });
      if (r && id.startsWith('shape:')) shapes.push(r as ShapeRecord);
    });
    shapes.sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));
    const byId = new Map(shapes.map((s) => [s.id, s]));
    const byParent = new Map<string, ShapeRecord[]>();
    for (const s of shapes) {
      const list = byParent.get(s.parentId);
      if (list) list.push(s); else byParent.set(s.parentId, [s]);
    }
    const pos = new Map(shapes.map((s, i) => [s.id, i]));
    this.cache = { shapes, byId, byParent, pos };
    return this.cache;
  }
  /** Drop cached reads (after raw Yjs writes to the doc). */
  invalidate() { this.cache = undefined; this.points = undefined; this.svgBytes = undefined; }

  /** Total ink points on the board must stay under the app's MAX_TOTAL_POINTS. */
  private points?: number;
  private checkPoints(type: ShapeType, props: Record<string, unknown>) {
    if (type !== 'draw') return props;
    this.points ??= this.shapes().reduce((n, s) => n + (s.type === 'draw' ? (s.props as { points: unknown[] }).points.length : 0), 0);
    const add = (props.points as unknown[]).length;
    if (this.points + add > MAX_TOTAL_POINTS) throw new BoardError('limit_exceeded', `boards are limited to ${MAX_TOTAL_POINTS} ink points`);
    this.points += add;
    return props;
  }

  /** Total icon SVG text on the board must stay under the app's MAX_TOTAL_SVG_BYTES (it drops records past it). */
  private svgBytes?: number;
  private checkSvgBytes(type: ShapeType, props: Record<string, unknown>, prev?: Record<string, unknown>) {
    if (type !== 'icon') return props;
    const size = (p?: Record<string, unknown>) => (typeof p?.svg === 'string' ? p.svg.length : 0);
    this.svgBytes ??= this.shapes().reduce((n, s) => n + (s.type === 'icon' ? size(s.props as Record<string, unknown>) : 0), 0);
    const add = size(props) - size(prev);
    if (add > 0 && this.svgBytes + add > MAX_TOTAL_SVG_BYTES) {
      throw new BoardError('limit_exceeded', `boards are limited to ${Math.round(MAX_TOTAL_SVG_BYTES / 1e6)} MB of icon SVG`);
    }
    this.svgBytes += add;
    return props;
  }

  /** Swap one record in the cache when its order and parent didn't change. */
  private replaceCached(old: ShapeRecord, rec: ShapeRecord) {
    const c = this.cache;
    if (!c) return;
    c.byId.set(rec.id, rec);
    const swap = (list: ShapeRecord[] | undefined) => {
      if (!list) return;
      const i = list.indexOf(old);
      if (i >= 0) list[i] = rec;
    };
    swap(c.byParent.get(rec.parentId));
    const pos = c.pos.get(rec.id);
    if (pos !== undefined && c.shapes[pos] === old) c.shapes[pos] = rec; else swap(c.shapes);
  }

  get(id: string): ShapeRecord | undefined { return this.load().byId.get(id); }
  shapes(): ShapeRecord[] { return this.load().shapes; }
  children(parentId: string): ShapeRecord[] { return this.load().byParent.get(parentId) ?? []; }
  count(): number { return this.load().shapes.length; }

  bindings(): Binding[] {
    const out: Binding[] = [];
    this.records.forEach((m, id) => {
      if (!id.startsWith('binding:') || !(m instanceof Y.Map)) return;
      const r = parseRecord({ id, ...m.toJSON() });
      if (r) out.push(r as unknown as Binding);
    });
    return out;
  }

  // ---------- writes ----------

  create(input: ShapeInput): ShapeRecord {
    const type = input.type;
    if (!SHAPE_TYPES.includes(type)) throw new BoardError('invalid_input', `unknown type ${String(type)}`);
    if (this.records.size >= MAX_SHAPES_PER_BOARD) throw new BoardError('limit_exceeded', `boards are limited to ${MAX_SHAPES_PER_BOARD} records`);
    const id = createShapeId();
    const parentId = this.checkParent(input.parentId ?? DEFAULT_PAGE, id);
    const rec = validateRecord({
      id, type, parentId,
      index: this.indexAtEnd(parentId),
      x: num(input.x ?? 0, 'x', Coord), y: num(input.y ?? 0, 'y', Coord),
      rotation: num(input.rotation ?? 0, 'rotation', { min: -1e4, max: 1e4 }),
      opacity: num(input.opacity ?? 1, 'opacity', { min: 0, max: 1 }),
      isLocked: input.isLocked ?? false,
      props: this.checkSvgBytes(type, this.checkPoints(type, parseProps(type, input.props))),
      meta: this.privateTag
        ? Meta.parse({ ...input.meta, [PRIVATE_META_KEY]: { ...this.privateTag } })
        : input.meta ? Meta.parse(input.meta) : {},
    });
    this.transact(() => {
      const m = new Y.Map<unknown>();
      for (const [k, v] of Object.entries(rec)) m.set(k, v);
      this.records.set(id, m);
    });
    // Keep the cache warm for bulk creates instead of rebuilding it each time.
    const c = this.load();
    c.pos.set(id, c.shapes.length); c.shapes.push(rec); c.byId.set(id, rec);
    const list = c.byParent.get(parentId); if (list) list.push(rec); else c.byParent.set(parentId, [rec]);
    return rec;
  }

  update(patch: ShapePatch): ShapeRecord {
    const cur = this.get(patch.id);
    const m = this.records.get(patch.id);
    if (!cur || !m) throw new BoardError('not_found', `${patch.id} not found`);
    if (cur.isLocked && patch.isLocked !== false && !structuralOnly(patch)) {
      throw new BoardError('locked', `${patch.id} is locked; unlock it first with isLocked:false`);
    }
    const next: Record<string, unknown> = {};
    if (patch.x !== undefined) next.x = num(patch.x, 'x', Coord);
    if (patch.y !== undefined) next.y = num(patch.y, 'y', Coord);
    if (patch.rotation !== undefined) next.rotation = num(patch.rotation, 'rotation', { min: -1e4, max: 1e4 });
    if (patch.opacity !== undefined) next.opacity = num(patch.opacity, 'opacity', { min: 0, max: 1 });
    if (patch.isLocked !== undefined) next.isLocked = Boolean(patch.isLocked);
    const parent = patch.parentId !== undefined ? this.checkParent(patch.parentId, patch.id) : cur.parentId;
    if (parent !== cur.parentId) { next.parentId = parent; next.index = this.indexAtEnd(parent); }
    if (patch.order) next.index = patch.order === 'front' ? this.indexAtEnd(parent) : this.indexAtStart(parent);
    if (patch.props) {
      const props: Record<string, unknown> = { ...cur.props, ...parsePartialProps(cur.type, patch.props) };
      for (const k of Object.keys(props)) if (props[k] === undefined) delete props[k]; // null in the patch = clear
      next.props = props;
    }
    if (patch.meta) {
      next.meta = Meta.parse({ ...(cur.meta as Record<string, unknown>), ...patch.meta });
    }
    const rec = validateRecord({ ...cur, ...next });
    if (next.props) this.checkSvgBytes(cur.type, next.props as Record<string, unknown>, cur.props as Record<string, unknown>);
    this.transact(() => { for (const [k, v] of Object.entries(next)) m.set(k, v); });
    if (next.parentId !== undefined || next.index !== undefined) this.invalidate();
    else this.replaceCached(cur, rec); // common case (move, restyle, retext): no re-scan of the board
    return rec;
  }

  /** Shapes that delete(ids) would remove: the ids plus all frame descendants. Throws on locked or missing. */
  collectDeletion(ids: string[]): string[] {
    const doomed = new Set<string>();
    const stack = [...ids];
    for (const id of ids) if (!this.get(id)) throw new BoardError('not_found', `${id} not found`);
    while (stack.length) {
      const id = stack.pop()!;
      if (doomed.has(id)) continue;
      const rec = this.get(id);
      if (!rec) continue;
      if (rec.isLocked) throw new BoardError('locked', `${id} is locked`);
      doomed.add(id);
      for (const c of this.children(id)) stack.push(c.id);
    }
    return [...doomed];
  }

  /** Delete shapes (already collected with collectDeletion) and bindings that touch them. */
  delete(doomedIds: string[]): void {
    const doomed = new Set(doomedIds);
    this.transact(() => {
      for (const b of this.bindings()) if (doomed.has(b.fromId) || doomed.has(b.toId)) this.records.delete(b.id);
      for (const id of doomed) this.records.delete(id);
    });
    this.invalidate();
  }

  /** Throws limit_exceeded unless `n` more records fit on the board. */
  assertRoom(n: number) {
    if (this.records.size + n > MAX_SHAPES_PER_BOARD) throw new BoardError('limit_exceeded', `boards are limited to ${MAX_SHAPES_PER_BOARD} records`);
  }

  /**
   * Create an arrow bound to two shapes. Each end attaches at a fixed contact
   * point: a side midpoint ('auto' = the side facing the other shape) or an
   * explicit box-normalized {x,y} (projected onto the shape's outline by the app).
   */
  connect(fromId: string, toId: string, props: Record<string, unknown> = {}, ends: ConnectEnds = {}): ShapeRecord {
    const a = this.get(fromId), b = this.get(toId);
    if (!a) throw new BoardError('not_found', `${fromId} not found`);
    if (!b) throw new BoardError('not_found', `${toId} not found`);
    if (fromId === toId) throw new BoardError('invalid_input', 'cannot connect a shape to itself');
    const anchors = { start: resolveAnchor(a, b, ends.from), end: resolveAnchor(b, a, ends.to) };
    this.assertRoom(3);
    const arrow = this.create({ type: 'arrow', props: { ...props, start: center(a), end: center(b) } });
    this.transact(() => {
      for (const [terminal, target] of [['start', fromId], ['end', toId]] as const) this.putBinding(arrow.id, terminal, target, anchors[terminal]);
    });
    return arrow;
  }

  /** Write a precise binding record. Returns its id. */
  private putBinding(arrowId: string, terminal: 'start' | 'end', toId: string, anchor: { x: number; y: number }): string {
    const id = createBindingId();
    const m = new Y.Map<unknown>();
    const rec = BindingRecord.parse({ id, type: 'arrow', fromId: arrowId, toId, terminal, normalizedAnchor: anchor, isPrecise: true });
    for (const [k, v] of Object.entries(rec)) m.set(k, v);
    this.records.set(id, m);
    return id;
  }

  /** Attach a loose arrow end to a shape at a fixed anchor (0..1 of its box). Returns the binding id. */
  bindTerminal(arrowId: string, terminal: 'start' | 'end', shapeId: string, anchor: { x: number; y: number }): string {
    if (terminal !== 'start' && terminal !== 'end') throw new BoardError('invalid_input', "terminal must be 'start' or 'end'");
    const arrow = this.get(arrowId);
    if (!arrow) throw new BoardError('not_found', `${arrowId} not found`);
    if (arrow.type !== 'arrow') throw new BoardError('invalid_input', `${arrowId} is not an arrow`);
    if (arrow.isLocked) throw new BoardError('locked', `${arrowId} is locked; unlock it first with isLocked:false`);
    const target = this.get(shapeId);
    if (!target) throw new BoardError('not_found', `${shapeId} not found`);
    if (target.type === 'arrow') throw new BoardError('invalid_input', 'an arrow end cannot attach to an arrow');
    if (this.bindings().some((x) => x.fromId === arrowId && x.terminal === terminal)) {
      throw new BoardError('invalid_input', `the ${terminal} of ${arrowId} is already connected`);
    }
    this.assertRoom(1);
    let id = '';
    this.transact(() => { id = this.putBinding(arrowId, terminal, shapeId, anchor); });
    return id;
  }

  /** Point a bound arrow end at another spot on its shape (0..1 in the shape's box). */
  setAnchor(bindingId: string, anchor: { x: number; y: number }) {
    const m = this.records.get(bindingId);
    if (!m || !bindingId.startsWith('binding:')) throw new BoardError('not_found', `${bindingId} not found`);
    const a = BindingRecord.shape.normalizedAnchor.parse(anchor);
    this.transact(() => m.set('normalizedAnchor', a));
  }

  /** Move where one end of a bound arrow touches its shape. Returns the new anchor. */
  setConnectionAnchor(arrowId: string, terminal: 'start' | 'end', anchor: AnchorInput): { x: number; y: number } {
    if (terminal !== 'start' && terminal !== 'end') throw new BoardError('invalid_input', "terminal must be 'start' or 'end'");
    const arrow = this.get(arrowId);
    if (!arrow) throw new BoardError('not_found', `${arrowId} not found`);
    if (arrow.type !== 'arrow') throw new BoardError('invalid_input', `${arrowId} is not an arrow`);
    if (arrow.isLocked) throw new BoardError('locked', `${arrowId} is locked; unlock it first with isLocked:false`);
    const binding = this.bindings().find((x) => x.fromId === arrowId && x.terminal === terminal);
    if (!binding) throw new BoardError('invalid_input', `the ${terminal} of ${arrowId} is not connected to a shape`);
    const target = this.get(binding.toId);
    if (!target) throw new BoardError('not_found', `${binding.toId} not found`);
    const other = this.bindings().find((x) => x.fromId === arrowId && x.terminal !== terminal);
    const otherShape = other ? this.get(other.toId) : undefined;
    const p = arrow.props as { start: { x: number; y: number }; end: { x: number; y: number } };
    const towards = otherShape ? center(otherShape) : { x: arrow.x + p[terminal === 'start' ? 'end' : 'start'].x, y: arrow.y + p[terminal === 'start' ? 'end' : 'start'].y };
    const normalizedAnchor = resolveAnchor(target, towards, anchor);
    const m = this.records.get(binding.id);
    if (!(m instanceof Y.Map)) throw new BoardError('not_found', `${binding.id} not found`);
    this.transact(() => {
      m.set('normalizedAnchor', normalizedAnchor);
      m.set('isPrecise', true);
    });
    return normalizedAnchor;
  }

  // ---------- helpers ----------

  private checkParent(parentId: string, childId: string): string {
    const pid = ParentId.parse(parentId);
    if (pid === DEFAULT_PAGE) return pid;
    const p = this.get(pid);
    if (!p) throw new BoardError('not_found', `parent ${pid} not found`);
    if (p.type !== 'frame') throw new BoardError('invalid_input', 'only frames can contain shapes');
    let cur: string | undefined = pid;
    for (let i = 0; cur && cur !== DEFAULT_PAGE && i < 1000; i++) {
      if (cur === childId) throw new BoardError('invalid_input', 'a frame cannot contain itself');
      cur = this.get(cur)?.parentId;
    }
    return pid;
  }
  private indexAtEnd(parentId: string): string {
    const kids = this.children(parentId);
    return generateKeyBetween(kids.length ? kids[kids.length - 1]!.index : null, null);
  }
  private indexAtStart(parentId: string): string {
    const kids = this.children(parentId);
    return generateKeyBetween(null, kids.length ? kids[0]!.index : null);
  }
}

function num(v: unknown, name: string, r: { min: number; max: number }): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < r.min || v > r.max) throw new BoardError('invalid_input', `${name} must be a number between ${r.min} and ${r.max}`);
  return v;
}

/** Where an arrow end touches a shape: a side, 'auto' (facing the other end), or a box-normalized {x,y}. */
export type AnchorInput = ConnectionSide | 'auto' | { x: number; y: number };
export interface ConnectEnds { from?: AnchorInput; to?: AnchorInput }

/** Normalized anchor for `input` on shape `s`; 'auto' picks the side facing `other`. */
export function resolveAnchor(s: ShapeRecord, other: ShapeRecord | { x: number; y: number }, input: AnchorInput = 'auto'): { x: number; y: number } {
  if (typeof input === 'object' && input !== null) {
    const { x, y } = input as { x: unknown; y: unknown };
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
      throw new BoardError('invalid_input', 'anchor x and y must be numbers from 0 to 1');
    }
    return { x, y };
  }
  if (input === 'auto') return { ...SIDE_ANCHORS[facingSide(bounds(s), s.rotation || 0, 'type' in other ? center(other as ShapeRecord) : other)] };
  if (typeof input === 'string' && (CONNECTION_SIDES as readonly string[]).includes(input)) return { ...SIDE_ANCHORS[input as ConnectionSide] };
  throw new BoardError('invalid_input', "side must be 'top', 'right', 'bottom', 'left', 'auto' or {x,y} from 0 to 1");
}

export function center(s: ShapeRecord): { x: number; y: number } {
  const b = bounds(s);
  return { x: clamp(b.x + b.w / 2), y: clamp(b.y + b.h / 2) };
}
/**
 * Locked shapes still take organizing changes, like in the app: group / ungroup
 * (meta.groupId), z-order and moving into a frame (parentId). Nothing that moves,
 * resizes or edits them.
 */
function structuralOnly(p: ShapePatch): boolean {
  for (const k of Object.keys(p) as Array<keyof ShapePatch>) {
    if (p[k] === undefined || k === 'id' || k === 'order' || k === 'parentId') continue;
    if (k === 'meta' && Object.keys(p.meta!).every((m) => m === 'groupId')) continue;
    return false;
  }
  return true;
}

export function bounds(s: ShapeRecord): Bounds {
  const p = s.props as Record<string, unknown>;
  if (s.type === 'arrow') {
    const st = p.start as { x: number; y: number }, en = p.end as { x: number; y: number };
    return { x: Math.min(st.x, en.x) + s.x, y: Math.min(st.y, en.y) + s.y, w: Math.abs(st.x - en.x), h: Math.abs(st.y - en.y) };
  }
  if (s.type === 'draw') {
    const pts = p.points as Array<[number, number, number]>;
    if (!pts.length) return { x: s.x, y: s.y, w: 0, h: 0 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x: s.x + x0, y: s.y + y0, w: x1 - x0, h: y1 - y0 };
  }
  const w = typeof p.w === 'number' ? p.w : 200;
  const h = typeof p.h === 'number' ? p.h : 40;
  return { x: s.x, y: s.y, w, h };
}
const clamp = (n: number) => Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, n));
