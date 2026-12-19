/**
 * BoardApi: the one surface both the direct MCP tools and code-mode scripts use.
 * Synchronous on purpose: a whole script runs against a staged copy of the doc and
 * commits as one change, or not at all.
 */
import { BoardStore, bounds, type AnchorInput, type Binding, type ConnectEnds, type BoardInfo, type ShapeInput, type ShapePatch, type Bounds } from './store.js';
import { BoardError } from '../errors.js';
import { SHAPE_TYPES, WORLD_LIMIT, createShapeId, hasGeoKind, parseProps, shapeKinds, type ShapeKind, type ShapeRecord, type ShapeType } from '../schema.js';
import type { CommentAuthor } from '@open-board/schema';
import {
  DEFAULT_THEME_ID, anchorDirection, applyStyleDefaults, beginSegmentDrag, cardinal, elbowLayout, getTheme, lanesFromPage, lanesToPage, manualRouteFits, mapLanes,
  MAX_ROUTE_LANES, mergeStyleDefaults, patchStyleDefaults, resolveStyleDefaults, routeFromLanes, themeStyleDefaults, THEMES, themePatch,
  type BoardTheme, type ManualRoute, type ResolvedStyleDefaults, type StyleDefaults, type ThemeDefaults, type Typography,
} from '@open-board/schema';
import * as Shapes from '@open-board/shapes';
import { resetAspectBox } from '@open-board/shapes';
import { z } from 'zod';
import { CONNECTION_SIDES, OPPOSITE_SIDE, placeNext, type PlaceMode } from '@open-board/schema';
import { arrowEndAim, arrowEndBox, arrowEndSide, routeAim, sideMidpoint, type ElbowBoxes } from '@open-board/schema';
import {
  ALIGN_KINDS, alignMoves, collectUnits, distributeMoves, layoutArrowPlan, layoutArrows, layoutMoves, rotatedAabb, SIDE_ANCHORS, tidyMoves,
  type AlignKind, type LayoutDirection, type LayoutItem, type LayoutMove, type UnitSet,
} from '@open-board/schema';
import { DEFAULT_PAGE } from '../schema.js';
import { MAX_CONNECT_NODES, orderNodes, planConnections, type ExistingLink } from '@open-board/schema';
import { FLOW_MAX_STEPS, buildGraph, flowOrder, graphEdges, incoming, outgoing, sources, type Graph, type Hop } from '@open-board/schema';
import { kindKey, embedOpenUrl, embedSiteName, defaultNodeOf, resolveNodeDefaults, themeNodeLayer, type DefaultNode } from '@open-board/schema';

export interface ThemeInfo {
  id: string; name: string; description: string; mode: string; current: boolean; defaults: ThemeDefaults;
  /** Font stacks per slot, and font/weight/tracking/line height per kind of text (sticky, geo, text, label). */
  fonts: BoardTheme['fonts']; typography: Typography;
}

/** Public theme summary (no render tokens). */
export const themeInfo = (t: BoardTheme) => ({ id: t.id, name: t.name, description: t.description, mode: t.mode, defaults: t.defaults, fonts: t.fonts, typography: t.typography });

/** create() input: a shape, or type 'node' for the board theme's default node. */
export type CreateInput = Omit<ShapeInput, 'type'> & { type: ShapeType | 'node' };

/** Fill props the caller left out with the board's default styles for that type. */
function withDefaults(i: ShapeInput, d: StyleDefaults): ShapeInput {
  return { ...i, props: applyStyleDefaults(i.type, (i.props ?? {}) as Record<string, unknown>, d) };
}
import { describeCommands, planCommand, type CommandInfo } from '@open-board/schema/commands';
import { stripImageMetadata } from './imageMeta.js';
import { CommentsStore, agentAuthor, viewThread, type CommentQuery, type ThreadView } from './comments.js';
import { cleanText, MAX_ACTIVITY_TITLE } from '@open-board/schema';
import { CollabDoc, isHiddenPrivate } from '@open-board/schema/collab';
import { BOARD_MEDIA_FULL, boardMedia, mediaBytes, putBoardMedia, refFor, PinDef, PinInput } from '@open-board/schema/engage';
import { EXPORT_OFFSET, MAX_EXPORT_STICKIES, cardState, exportRowsOf, getKind, lockedChanges, parseDef, parseResults, planExport, readSnapshot, scaleCardHeight, type ActivitySnapshot, type CardState } from '@open-board/schema/engage';

/** An activity card as the model sees it (plan 01, 6.1). */
export interface ActivityView {
  id: string; kind: string; title: string;
  state: CardState; hidden: boolean; revision: number; respondents: number;
}
/** Activity cards listed by activities(). */
export const MAX_ACTIVITY_LIST = 200;
/** Result rows returned per activity. */
export const MAX_RESULT_ROWS = 100;
/** Gap between existing content and a new card placed without x, y. */
const PLACE_GAP = 80;
import type { Author } from '@open-board/schema/collab';
import {
  MAX_NAMED_VERSIONS, MAX_UNNAMED_VERSIONS, MAX_VERSIONS_LISTED, applyRestore, contentToDoc, createVersion, docContent, listVersions, readVersion, restorePlan,
  type SaveResult, type VersionHeader,
} from '@open-board/schema/versions';

/** How a version shows up to the model. Authors are as their peers claimed them. */
export interface VersionView {
  id: string; at: string; kind: VersionHeader['kind']; name?: string;
  by: AuthorView; editors?: AuthorView[];
  /** Records in the version (shapes and connections). */
  records: number;
  /** Compressed size in bytes. */
  bytes: number;
  restoredFrom?: { id: string; at: string; name?: string };
}
export interface AuthorView { name: string; isAgent?: true; you?: true }

const authorView = (a: Author, meKey?: string): AuthorView => ({ name: a.name, ...(a.isAgent ? { isAgent: true as const } : {}), ...(a.key === meKey ? { you: true as const } : {}) });

export function versionView(h: VersionHeader, meKey?: string): VersionView {
  return {
    id: h.id, at: new Date(h.at).toISOString(), kind: h.kind, ...(h.name ? { name: h.name } : {}),
    by: authorView(h.by, meKey),
    ...(h.editors?.length ? { editors: h.editors.map((e) => authorView(e, meKey)) } : {}),
    records: h.counts.records, bytes: h.bytes,
    ...(h.from ? { restoredFrom: { id: h.from.id, at: new Date(h.from.at).toISOString(), ...(h.from.name ? { name: h.from.name } : {}) } } : {}),
  };
}

export interface RestoreResult {
  /** True when the board was changed (false on a dry run or when it already matched). */
  restored: boolean;
  dryRun: boolean;
  added: number; updated: number; removed: number;
  /** Version holding the board as it was just before (the newest version when that already matched; missing when it didn't fit). */
  beforeVersionId?: string;
  /** Version holding the board as restored (missing when it didn't fit). */
  newVersionId?: string;
  /** Set when a version could not be saved (too big, history full). */
  warning?: string;
}

const SAVE_FAILURE: Record<Exclude<SaveResult, { ok: true }>['reason'], string> = {
  empty: 'the board is empty',
  duplicate: 'it matches the newest version',
  too_big: 'the board is too big to keep a version',
  too_many_named: `${MAX_NAMED_VERSIONS} named versions is the limit`,
  full: 'version history is full',
};
/** Versions one call or script may open (each inflates up to 16 MB). */
export const MAX_VERSION_READS_PER_CALL = 3;

export const saveFailure = (r: Exclude<SaveResult, { ok: true }>) => SAVE_FAILURE[r.reason];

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
  text?: string; emoji?: string; color?: string; parentId?: string; geo?: string; name?: string;
  /** Icons: "packId/shapeId" they came from. */
  pack?: string;
  /** Activity cards: the activity kind. */
  kind?: string;
  /** Icons: background box fill kind (left out when none). */
  fill?: string;
  locked?: true; groupId?: string; link?: string;
  /** Own rotation in degrees, clockwise (missing = upright). */
  rotation?: number;
  /** Mirrored drawing (geo shapes and icons). */
  flipX?: true; flipY?: true;
  /** Open comment threads pinned to this shape. */
  comments?: number;
}

/**
 * Most characters a flowSteps result may serialize to. Kept under the MCP tool result cap
 * (tools.ts MAX_RESULT_CHARS, 32k) so get_flow returns whole JSON, never a cut preview.
 */
export const FLOW_MAX_CHARS = 28_000;
/** Most start ids listed in a flowSteps result (the walk itself still starts from all of them). */
export const FLOW_MAX_START = 200;

export interface FlowHopView { id: string; from: string; to?: string; label?: string }
export interface FlowView {
  start: string[];
  steps: Array<{ step: number; nodes: Array<{ id: string; type: string; text?: string }>; arrows: FlowHopView[]; loopBacks: FlowHopView[]; deadEnds: FlowHopView[] }>;
  /** Shapes listed in steps (start included); shapes the output cap cut are not counted. */
  reached: number;
  /** Shapes with at least one arrow attached that the walk never reached. */
  unreached: number;
  truncated: boolean;
}

export type { AlignKind } from '@open-board/schema';

/** Result of align / distribute / tidy / layout: shapes written, and ids left out (locked shapes, connected arrows). */
export interface OrganizeResult { updated: string[]; skipped: string[] }
export type LayoutOp =
  | { op: 'align'; kind: AlignKind }
  | { op: 'distribute'; axis: 'x' | 'y' }
  | { op: 'tidy'; gap?: number; cols?: number }
  | { op: 'layout'; direction: LayoutDirection; rankGap?: number; nodeGap?: number };
const LAYOUT_MIN = { align: 2, distribute: 3, tidy: 2, layout: 2 } as const;
const gapOpt = (v: unknown, name: string): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new BoardError('invalid_input', `${name} must be a number`);
  return Math.max(0, Math.min(1000, v));
};

export interface FindQuery {
  type?: ShapeType | ShapeType[];
  parentId?: string;
  /** Case-insensitive substring match on text, label or frame name. */
  text?: string;
  /** Only shapes intersecting this box. */
  within?: Bounds;
  ids?: string[];
  /** Members of this group (meta.groupId, as returned in rows). */
  groupId?: string;
  /** Shapes of the same kind as this shape id (same type; for geo, same props.geo). */
  sameAs?: string;
  /** Leave these ids out ("everything except"). */
  excludeIds?: string[];
  /**
   * Shapes linked to this shape by arrows, up to `depth` hops (1..10, default 1).
   * direction: 'out' follows arrowheads, 'in' walks against them, 'both' ignores them (default).
   * Two-way arrows (equal heads) count both ways. The shape itself is left out.
   */
  connectedTo?: { id: string; direction?: 'in' | 'out' | 'both'; depth?: number };
  limit?: number;
  offset?: number;
}

export type NextDir = 'top' | 'right' | 'bottom' | 'left';
export interface ArrowEndShapeOptions {
  /** Which loose end. Default: 'end' if loose, else 'start'. */
  terminal?: 'start' | 'end';
  /** Shape kind. Default: a copy of the shape at the other end, else the theme's default node, else geo. */
  type?: 'geo' | 'sticky';
  geo?: string;
  text?: string;
  props?: Record<string, unknown>;
}

export interface FlowStep { dir: NextDir; text?: string; branch?: boolean; from?: number | 'start'; props?: Record<string, unknown> }
export const MAX_FLOW_STEPS = 200;
/** Marker in `changed` for a board name/icon change (not a record id). */
export const BOARD_META_ID = 'board:meta';

/** The picture fields of a pin def (MCP input), checked for script callers. */
const PIN_PICTURE_FIELDS = PinInput.pick({ imageBase64: true, imageMediaId: true, imageFromShapeIds: true, imageAlt: true });

export class BoardApi {
  writes = 0;
  deletes = 0;
  /** Set once a limit is hit. A poisoned run must never be committed, even if the caller caught the error. */
  poisoned = false;
  /** Versions opened by this call or script (see MAX_VERSION_READS_PER_CALL). */
  versionReads = 0;
  /** Versions this call may open: MAX_VERSION_READS_PER_CALL, or fewer left in the board's per-minute limit (scripts). */
  versionReadBudget = MAX_VERSION_READS_PER_CALL;
  readonly changed = new Set<string>();
  readonly commentStore: CommentsStore;
  constructor(
    readonly store: BoardStore, readonly readonly: boolean, readonly limits: Limits = DEFAULT_LIMITS,
    /** Who new comments are from. */
    readonly author: CommentAuthor = agentAuthor('anonymous'),
  ) {
    this.commentStore = new CommentsStore(store.doc);
  }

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
    const exclude = q.excludeIds ? new Set(q.excludeIds) : null;
    const kind = q.sameAs !== undefined ? kindKey(this.get(q.sameAs)) : null;
    const linked = q.connectedTo ? this.linkedTo(q.connectedTo) : null;
    const limit = Math.min(Math.max(1, q.limit ?? 100), this.limits.maxFind);
    const offset = Math.max(0, q.offset ?? 0);
    const hits = this.store.shapes().filter((s) => {
      if (types && !types.has(s.type as ShapeType)) return false;
      if (ids && !ids.has(s.id)) return false;
      if (exclude?.has(s.id)) return false;
      if (linked && !linked.has(s.id)) return false;
      if (q.groupId !== undefined && groupOf(s) !== q.groupId) return false;
      if (kind !== null && kindKey(s) !== kind) return false;
      if (q.parentId && s.parentId !== q.parentId) return false;
      if (needle && !searchText(s).toLowerCase().includes(needle)) return false;
      if (q.within && !intersects(bounds(s), q.within)) return false;
      return true;
    });
    // Open comment threads pinned to each shape.
    const counts = new Map<string, number>();
    for (const t of this.commentStore.threads()) if (t.anchor && !t.resolved) counts.set(t.anchor.id, (counts.get(t.anchor.id) ?? 0) + 1);
    const page = hits.slice(offset, offset + limit).map((s) => {
      const o = summarize(s);
      const n = counts.get(s.id);
      if (n) o.comments = n;
      return o;
    });
    return { shapes: page, total: hits.length, nextOffset: offset + limit < hits.length ? offset + limit : null };
  }

  get(id: string): ShapeRecord {
    const s = this.store.get(id);
    if (!s) throw new BoardError('not_found', `${id} not found`);
    return s;
  }

  /** Arrows with resolved endpoints, optionally only those touching one shape. */
  connections(shapeId?: string) {
    type Anchor = { x: number; y: number } | 'auto';
    const byArrow = new Map<string, { id: string; from?: string; to?: string; fromAnchor?: Anchor; toAnchor?: Anchor; label?: string }>();
    for (const b of this.store.bindings()) {
      const arrowId = String(b.fromId);
      const e = byArrow.get(arrowId) ?? { id: arrowId };
      // 'auto' = legacy end that re-clips toward the other end as shapes move.
      const anchor: Anchor = b.isPrecise ? { x: b.normalizedAnchor.x, y: b.normalizedAnchor.y } : 'auto';
      if (b.terminal === 'start') { e.from = String(b.toId); e.fromAnchor = anchor; } else { e.to = String(b.toId); e.toAnchor = anchor; }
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

  /** Arrow graph of the board (arrowheads decide direction; equal heads = two-way). */
  private graph(): Graph {
    return buildGraph(graphEdges({
      bindings: this.store.bindings(),
      arrow: (id) => {
        const a = this.store.get(id);
        if (!a || a.type !== 'arrow') return undefined;
        const p = a.props as { arrowheadStart: 'none' | 'arrow' | 'dot'; arrowheadEnd: 'none' | 'arrow' | 'dot' };
        return { arrowheadStart: p.arrowheadStart, arrowheadEnd: p.arrowheadEnd };
      },
      node: (id) => {
        const s = this.store.get(id);
        return !!s && s.type !== 'arrow';
      },
    }));
  }

  /** Node ids within `depth` hops of `id` (find's connectedTo). */
  private linkedTo(q: NonNullable<FindQuery['connectedTo']>): Set<string> {
    const dir = q.direction ?? 'both';
    if (!['in', 'out', 'both'].includes(dir)) throw new BoardError('invalid_input', "connectedTo.direction must be 'in', 'out' or 'both'");
    const depth = Math.min(10, Math.max(1, Math.floor(q.depth ?? 1)));
    this.get(q.id);
    const g = this.graph();
    const next = (id: string): Hop[] => {
      if (dir === 'out') return outgoing(g, id);
      if (dir === 'in') return incoming(g, id).map((h) => ({ arrow: h.arrow, from: id, to: h.from }));
      return (g.byNode.get(id) ?? []).map((e) => ({ arrow: e.arrowId, from: id, to: e.from === id ? e.to : e.from }));
    };
    const seen = new Set([q.id]);
    let frontier = [q.id];
    for (let d = 0; d < depth && frontier.length; d++) {
      const nextFront: string[] = [];
      for (const id of frontier) {
        for (const h of next(id)) {
          if (h.to !== undefined && !seen.has(h.to)) {
            seen.add(h.to);
            nextFront.push(h.to);
          }
        }
      }
      frontier = nextFront;
    }
    seen.delete(q.id);
    return seen;
  }

  /**
   * Walk the arrows downstream in waves (the order the app's flow play-through uses).
   * startIds omitted: every shape with an arrow leaving and none coming in.
   */
  flowSteps(startIds?: string | string[], opts: { maxSteps?: number } = {}): FlowView {
    const ids = startIds === undefined ? undefined : Array.isArray(startIds) ? startIds : [startIds];
    if (ids) {
      if (ids.length > 50) throw new BoardError('invalid_input', 'at most 50 start ids');
      for (const id of ids) {
        const s = this.store.get(String(id));
        if (!s || s.type === 'arrow') throw new BoardError('not_found', `${String(id)} is not a shape on this board`);
      }
    }
    const rawMax: unknown = opts.maxSteps === undefined ? 200 : opts.maxSteps;
    if (typeof rawMax !== 'number' || !Number.isFinite(rawMax)) throw new BoardError('invalid_input', 'maxSteps must be a finite number');
    const maxSteps = Math.min(FLOW_MAX_STEPS, Math.max(1, Math.floor(rawMax)));
    const g = this.graph();
    const order = flowOrder(g, ids ?? sources(g), {
      maxSteps,
      pos: (id) => {
        const s = this.store.get(id);
        return s && { x: s.x, y: s.y };
      },
    });
    const cap = this.limits.maxFind * 4;
    let used = 0;
    let truncated = order.truncated;
    // The start list gets at most a quarter of the size budget; the steps get the rest.
    const start: string[] = [];
    let startChars = 0;
    for (const id of order.start) {
      const size = JSON.stringify(id).length + 1;
      if (start.length >= FLOW_MAX_START || startChars + size > FLOW_MAX_CHARS / 4) break;
      startChars += size;
      start.push(id);
    }
    if (start.length < order.start.length) truncated = true;
    // Serialized size so far: envelope and start list, then each row as it is added (with a comma).
    const envelope = JSON.stringify({ start, steps: [], reached: Number.MAX_SAFE_INTEGER, unreached: Number.MAX_SAFE_INTEGER, truncated: true });
    let chars = envelope.length;
    const full = () => chars >= FLOW_MAX_CHARS;
    const cut = (t: unknown) => String(t ?? '').slice(0, 200);
    const hopView = (h: Hop): FlowHopView => {
      const o: FlowHopView = { id: h.arrow, from: h.from };
      if (h.to !== undefined) o.to = h.to;
      const label = cut((this.store.get(h.arrow)?.props as Record<string, unknown> | undefined)?.text);
      if (label) o.label = label;
      return o;
    };
    const take = <T, U>(list: readonly T[], fn: (x: T) => U): U[] => {
      const out: U[] = [];
      for (const x of list) {
        if (used >= cap) break;
        const row = fn(x);
        const size = JSON.stringify(row).length + 1;
        if (chars + size > FLOW_MAX_CHARS) {
          chars = FLOW_MAX_CHARS;
          break;
        }
        chars += size;
        out.push(row);
        used++;
      }
      if (out.length < list.length) truncated = true;
      return out;
    };
    // Room for one empty step object.
    const STEP_SHELL = JSON.stringify({ step: FLOW_MAX_STEPS, nodes: [], arrows: [], loopBacks: [], deadEnds: [] }).length + 1;
    const reached = new Set<string>();
    const steps: FlowView['steps'] = [];
    for (let i = 0; i < order.steps.length && used < cap && !full(); i++) {
      const st = order.steps[i]!;
      if (chars + STEP_SHELL > FLOW_MAX_CHARS) break;
      chars += STEP_SHELL;
      const nodes = take(st.nodes, (id) => {
        const s = this.store.get(id);
        const o: { id: string; type: string; text?: string } = { id, type: s?.type ?? 'unknown' };
        const text = cut(s ? searchText(s) : '');
        if (text) o.text = text;
        return o;
      });
      for (const n of nodes) reached.add(n.id);
      steps.push({
        step: i,
        nodes,
        arrows: take(st.arrows, hopView),
        loopBacks: take(st.backArrows, hopView),
        deadEnds: take(st.deadEnds, hopView),
      });
    }
    if (steps.length < order.steps.length) truncated = true;
    const walked = new Set<string>();
    for (const st of order.steps) for (const n of st.nodes) walked.add(n);
    let unreached = 0;
    for (const id of g.byNode.keys()) if (!walked.has(id)) unreached++;
    return { start, steps, reached: reached.size, unreached, truncated };
  }

  /** Comment threads, oldest first. Default: open threads only. Pictures are not returned (hasImage flag). */
  comments(q: CommentQuery = {}): { threads: ThreadView[]; total: number; nextOffset: number | null } {
    const status = q.status ?? 'open';
    if (!['open', 'resolved', 'all'].includes(status)) throw new BoardError('invalid_input', 'status must be open, resolved or all');
    const needle = q.text?.toLowerCase();
    const limit = Math.min(Math.max(1, q.limit ?? 50), this.limits.maxFind);
    const offset = Math.max(0, q.offset ?? 0);
    const hits = this.commentStore.threads().filter((t) => {
      if (status === 'open' && t.resolved) return false;
      if (status === 'resolved' && !t.resolved) return false;
      if (q.shapeId && t.anchor?.id !== q.shapeId) return false;
      if (needle && !t.comments.some((c) => c.text.toLowerCase().includes(needle))) return false;
      return true;
    });
    return { threads: hits.slice(offset, offset + limit).map((t) => viewThread(t)), total: hits.length, nextOffset: offset + limit < hits.length ? offset + limit : null };
  }

  /** Board name and icon. */
  info(): BoardInfo {
    return this.store.info();
  }

  // ---------------- version history ----------------

  /** Saved versions, newest first. */
  versions(q: { namedOnly?: boolean; limit?: number } = {}) {
    const all = listVersions(this.store.doc, { namedOnly: q.namedOnly === true });
    const limit = Math.min(Math.max(1, Math.floor(Number(q.limit ?? 50)) || 50), MAX_VERSIONS_LISTED);
    return {
      versions: all.slice(0, limit).map((h) => versionView(h, this.author.id)),
      total: all.length,
      limits: { named: MAX_NAMED_VERSIONS, unnamed: MAX_UNNAMED_VERSIONS },
    };
  }

  /**
   * One version: its summary (as get_board_summary), what restoring it would change, and optionally
   * its shapes (find query). Reads a throwaway copy; the board is untouched.
   */
  version(id: string, find?: FindQuery) {
    if (this.versionReads >= this.versionReadBudget) {
      if (this.versionReadBudget < MAX_VERSION_READS_PER_CALL) throw new BoardError('rate_limited', 'too many versions opened on this board in the last minute; wait and retry');
      throw new BoardError('limit_exceeded', `at most ${MAX_VERSION_READS_PER_CALL} versions can be opened per call or script`);
    }
    this.versionReads++;
    const v = readVersion(this.store.doc, String(id));
    const cur = docContent(this.store.doc);
    const plan = restorePlan(cur.records, cur.meta, v);
    const doc = contentToDoc(v);
    try {
      const view = new BoardApi(new BoardStore(doc), true, this.limits, this.author);
      return {
        version: versionView(v.header, this.author.id),
        summary: { ...view.summary(), ...(v.meta.theme ? { theme: v.meta.theme } : {}) },
        diff: { added: plan.added, updated: plan.updated, removed: plan.removed, boardInfo: plan.meta !== null },
        ...(v.skipped || v.overLimit ? { skipped: v.skipped + v.overLimit } : {}),
        ...(find ? { shapes: view.find(find) } : {}),
      };
    } finally { doc.destroy(); }
  }

  /**
   * Put the board back as it was in a version, non-destructively: save the current board as a
   * "before-restore" version, apply the changes, then save a "restore" version. Comments and
   * session state are untouched. Runs on the staged doc, so everything commits as one change
   * (undo_last_change reverts the board; the versions stay). Not limited by maxWrites/maxDeletes:
   * the service caps its budget cost and rate instead.
   */
  restoreVersion(id: string, by: Author, opts: { dryRun?: boolean } = {}): RestoreResult {
    this.assertWritable();
    const doc = this.store.doc;
    const now = Date.now();
    const v = readVersion(doc, String(id), now);
    const cur = docContent(doc);
    const plan = restorePlan(cur.records, cur.meta, v);
    const dryRun = opts.dryRun === true;
    const counts = { added: plan.added, updated: plan.updated, removed: plan.removed };
    if (dryRun || (!plan.puts.length && !plan.deletes.length && !plan.meta)) return { restored: false, dryRun, ...counts };

    const out: RestoreResult = { restored: true, dryRun, ...counts };
    const warn: string[] = [];
    const origin = this.store.origin;
    const before = createVersion(doc, { by, kind: 'before-restore', content: cur, now }, origin);
    if (before.ok) out.beforeVersionId = before.header.id;
    else if (before.reason === 'duplicate') out.beforeVersionId = listVersions(doc, { now })[0]?.id;
    else warn.push(`the board before the restore was not saved as a version: ${saveFailure(before)}`);

    this.store.transact(() => applyRestore(doc, plan));
    this.store.invalidate();
    for (const r of plan.puts) this.changed.add(r.id);
    for (const rid of plan.deletes) this.changed.add(rid);
    if (plan.meta) this.changed.add(BOARD_META_ID);
    this.writes += plan.puts.length;
    this.deletes += plan.deletes.length;

    const h = v.header;
    const after = createVersion(doc, { by, kind: 'restore', content: docContent(doc), from: { id: h.id, at: h.at, name: h.name }, now }, origin);
    if (after.ok) out.newVersionId = after.header.id;
    else warn.push(`the restored board was not saved as a version: ${saveFailure(after)}`);
    if (warn.length) out.warning = warn.join('; ');
    return out;
  }

  // ---------------- writes ----------------

  /** Start a comment thread pinned to a shape (top-right corner, moves with it) or at a board point. */
  comment(input: { text: string; shapeId?: string; x?: number; y?: number }): string {
    this.spend(1);
    const pos = this.commentPos(input);
    const { threadId, commentId } = this.commentStore.createThread(pos, this.author, input.text);
    this.changed.add(threadId).add(commentId);
    return threadId;
  }

  /** Move one of your own comment threads onto a shape (top-right corner) or to a board point. */
  moveComment(threadId: string, to: { shapeId?: string; x?: number; y?: number }): string {
    this.spend(1);
    const id = String(threadId);
    this.commentStore.move(id, this.author.id, this.commentPos(to ?? {}));
    this.changed.add(id);
    return id;
  }

  /** Where a comment goes: pinned to a shape's top-right corner, or at a board point. */
  private commentPos(input: { shapeId?: string; x?: number; y?: number }): { x: number; y: number; anchor: { id: string; nx: number; ny: number } | null } {
    if (input.shapeId) {
      const b = bounds(this.get(input.shapeId));
      return { x: b.x + b.w, y: b.y, anchor: { id: input.shapeId, nx: 1, ny: 0 } };
    }
    const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= WORLD_LIMIT;
    if (!ok(input.x) || !ok(input.y)) throw new BoardError('invalid_input', 'give shapeId, or x and y');
    return { x: input.x, y: input.y, anchor: null };
  }

  reply(threadId: string, text: string): string {
    this.spend(1);
    const id = this.commentStore.reply(String(threadId), this.author, text);
    this.changed.add(id);
    return id;
  }

  resolveComment(threadId: string, resolved = true): string {
    this.spend(1);
    this.commentStore.setResolved(String(threadId), resolved !== false);
    this.changed.add(String(threadId));
    return String(threadId);
  }

  /** Delete a thread (with its replies) or a single reply. */
  deleteComment(id: string): string[] {
    this.assertWritable();
    const t = String(id);
    const n = t.startsWith('thread:') ? 1 + this.commentStore.thread(t).comments.length : 1;
    if (this.deletes + n > this.limits.maxDeletes) {
      this.poisoned = true;
      throw new BoardError('limit_exceeded', `more than ${this.limits.maxDeletes} deletions in one call`);
    }
    const gone = this.commentStore.delete(t);
    this.deletes += gone.length;
    for (const k of gone) this.changed.add(k);
    return gone;
  }

  /** Rename the board and/or set its icon ("" removes the icon). */
  setInfo(patch: { name?: string; icon?: string }): BoardInfo {
    this.spend(1);
    if (this.store.setInfo(patch ?? {})) this.changed.add(BOARD_META_ID);
    return this.store.info();
  }

  create(input: CreateInput | CreateInput[]): string[] {
    const list = Array.isArray(input) ? input : [input];
    if (list.some((i) => !i || typeof i !== 'object' || Array.isArray(i))) throw new BoardError('invalid_input', 'each shape must be an object');
    this.spend(list.length);
    const d = this.newShapeDefaults();
    const node = list.some((i) => i?.type === 'node') ? this.defaultNode() : null;
    return list.map((raw) => {
      let i = raw as ShapeInput;
      if (raw?.type === 'node' && node) {
        i = { ...raw, type: node.type, props: node.type === 'geo' ? { geo: node.geo, ...(raw.props ?? {}) } : raw.props };
      }
      const s = this.store.create(withDefaults(i, d));
      this.changed.add(s.id);
      return s.id;
    });
  }

  // ---------------- audience activities (engage) ----------------
  // Board-side only: cards, their stored results snapshot and export. Running a live session
  // (start, answers) is done with the engage tools, which also refresh the snapshot.

  /** The activity card record, or not_found / invalid_input. */
  activityCard(id: string): ShapeRecord & { results?: unknown } {
    const s = this.get(String(id));
    if (s.type !== 'activity') throw new BoardError('invalid_input', `${id} is not an activity card`);
    return s as ShapeRecord & { results?: unknown };
  }

  /** Stored results snapshot of a card (null for a draft). */
  activitySnapshot(id: string): ActivitySnapshot | null {
    return readSnapshot(this.activityCard(id).results);
  }

  /** View of one card from the board alone: state against the board's live session link. */
  activityView(id: string): ActivityView {
    const s = this.activityCard(id);
    const raw = (s.props as { def: Record<string, unknown> }).def;
    const def = parseDef(raw);
    const results = readSnapshot(s.results);
    const live = new CollabDoc(this.store.doc, null).engage()?.sessionId ?? null;
    return {
      id: s.id,
      kind: String(raw.kind),
      title: cleanText(def?.title ?? raw.title, MAX_ACTIVITY_TITLE),
      state: cardState(results, live),
      hidden: results?.hidden ?? def?.hideResults ?? false,
      revision: results?.rev ?? 0,
      respondents: results?.respondents ?? 0,
    };
  }

  /** Activity cards on the board, in board order. */
  activities(): Array<ActivityView & Bounds> {
    return this.store.shapes().filter((s) => s.type === 'activity').slice(0, MAX_ACTIVITY_LIST)
      .map((s) => ({ ...this.activityView(s.id), ...round(bounds(s)) }));
  }

  /** Def, results (the kind's schema; null for a draft) and result rows from the card's stored snapshot. */
  activityResults(id: string): { activity: ActivityView; def: Record<string, unknown>; results: unknown; rows: Array<{ text: string; value?: number }> } {
    const s = this.activityCard(id);
    const raw = (s.props as { def: Record<string, unknown> }).def;
    const snap = readSnapshot(s.results);
    return { activity: this.activityView(id), def: parseDef(raw) ?? raw, ...resultsOf(raw, snap) };
  }

  /**
   * Add an activity card (a draft) with a definition of a registered kind. Strings are cleaned and the
   * kind's schema applies its defaults. Without x, y it goes inside the frame (parentId) or to the
   * right of the board's content. Returns the card id.
   */
  createActivity(def: unknown, o: { x?: number; y?: number; w?: number; h?: number; parentId?: string } = {}): string {
    this.assertWritable();
    if (def && typeof def === 'object' && (def as { kind?: unknown }).kind === 'pin') def = this.pinPicture(def as PinInput);
    let { x, y } = o;
    if (x === undefined || y === undefined) {
      const parent = o.parentId ? this.get(o.parentId) : undefined;
      const b = parent ? null : this.summary().bounds;
      const at = parent ? { x: parent.x + 40, y: parent.y + 40 } : b ? { x: b.x + b.w + PLACE_GAP, y: b.y } : { x: 0, y: 0 };
      x ??= at.x; y ??= at.y;
    }
    const props: Record<string, unknown> = { def };
    const size = getKind((def as { kind?: unknown } | null)?.kind)?.size;
    if (o.w !== undefined || size) props.w = o.w ?? size!.w;
    if (o.h !== undefined || size) props.h = o.h ?? size!.h;
    const id = this.create({ type: 'activity', x, y, parentId: o.parentId, props })[0]!;
    // Scales: a card with many statements starts tall enough for them (as the web editor grows it).
    const props0 = this.get(id).props as { h: number; def: { kind?: unknown; statements?: unknown } };
    if (o.h === undefined && props0.def.kind === 'scale' && Array.isArray(props0.def.statements)) {
      const h = scaleCardHeight(props0.def.statements.length);
      if (h > props0.h) this.store.update({ id, props: { h } });
    }
    return id;
  }

  /**
   * Pin on image (plan 11, 8): resolve one picture source of the MCP input into def.image (bytes go to
   * the board's media map, never into props) or def.source (shapes a browser tab captures).
   */
  private pinPicture(input: PinInput): Record<string, unknown> {
    const { imageBase64, imageMediaId, imageFromShapeIds, imageAlt, ...rest } = input;
    // Script callers skip the tool's input schema: check the picture fields here.
    const fields = PIN_PICTURE_FIELDS.safeParse({ imageBase64, imageMediaId, imageFromShapeIds, imageAlt });
    if (!fields.success) {
      const issue = fields.error.issues[0]!;
      throw new BoardError('invalid_input', `${issue.path.join('.') || 'def'}: ${issue.message}`);
    }
    const given = [imageBase64, imageMediaId, imageFromShapeIds].filter((v) => v !== undefined).length;
    if (given > 1) throw new BoardError('invalid_input', 'pass at most one of imageBase64, imageMediaId, imageFromShapeIds');
    const alt = cleanText(imageAlt ?? '', 300);
    const out: Record<string, unknown> = { ...rest };
    if (imageAlt !== undefined && (given === 0 || imageFromShapeIds !== undefined)) {
      const image = rest.image;
      if (given === 0 && image && typeof image === 'object') out.image = { ...image, alt };
      else {
        throw new BoardError('invalid_input', 'imageAlt needs a picture: pass imageBase64 or imageMediaId with it (a captured picture takes its frame\'s name; change the description in the app)');
      }
    }
    if (imageBase64 !== undefined) {
      let bytes: Uint8Array;
      try {
        const clean = imageBase64.replace(/^data:image\/[a-z]+;base64,/, '').replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('bad base64');
        bytes = new Uint8Array(Buffer.from(clean, 'base64'));
      } catch {
        throw new BoardError('invalid_input', 'imageBase64 is not valid base64');
      }
      // No EXIF (GPS, camera serials) or text chunks on the board; size and hash checks see the stripped bytes.
      const ref = putBoardMedia(this.store.doc, stripImageMetadata(bytes), this.store.origin);
      // A capture (imageFromShapeIds) counts against the same board budget, so don't offer it then.
      if (typeof ref === 'string') throw new BoardError('invalid_input', ref === BOARD_MEDIA_FULL ? ref : `${ref}; or pass imageFromShapeIds`);
      out.image = { ...ref, alt };
      out.source = { type: 'upload' };
    } else if (imageMediaId !== undefined) {
      const bytes = boardMedia(this.store.doc).get(imageMediaId);
      const ref = bytes instanceof Uint8Array ? refFor(bytes) : null;
      if (!ref || typeof ref === 'string' || ref.id !== imageMediaId || !mediaBytes(boardMedia(this.store.doc), ref)) {
        throw new BoardError('not_found', `no picture ${imageMediaId} on this board`);
      }
      out.image = { ...ref, alt };
      out.source = { type: 'upload' };
    } else if (imageFromShapeIds !== undefined) {
      for (const id of imageFromShapeIds) this.get(id);
      out.image = null;
      out.source = { type: 'shapes', ids: imageFromShapeIds };
    }
    return out;
  }

  /** Change display or reveal fields of a pin card's def (undoable). */
  updatePin(id: string, patch: { display?: 'dots' | 'heatmap'; revealCorrect?: boolean }): Record<string, unknown> {
    const s = this.activityCard(id);
    const raw = (s.props as { def: Record<string, unknown> }).def;
    if (raw.kind !== 'pin') throw new BoardError('invalid_input', 'this action is for pin on image activities only');
    const cur = PinDef.safeParse(raw);
    if (!cur.success) throw new BoardError('invalid_input', 'this card\'s definition is not valid; edit it first');
    // Scripts pass plain JSON: take only the two fields, checked.
    const { display, revealCorrect } = (patch ?? {}) as { display?: unknown; revealCorrect?: unknown };
    if (display !== undefined && display !== 'dots' && display !== 'heatmap') throw new BoardError('invalid_input', 'display must be dots or heatmap');
    if (revealCorrect !== undefined && typeof revealCorrect !== 'boolean') throw new BoardError('invalid_input', 'revealCorrect must be true or false');
    if (revealCorrect && cur.data.correct.length === 0) throw new BoardError('invalid_input', 'this activity has no correct area');
    const next = { ...cur.data, ...(display !== undefined ? { display } : {}), ...(revealCorrect !== undefined ? { revealCorrect } : {}) };
    this.update({ id, props: { def: next } });
    return next;
  }

  /**
   * Kind-specific facilitator op that edits the card's definition (the kind's `defAction`, e.g. word
   * cloud hide / unhide / merge / unmerge). Undoable; works on drafts; a live session republishes it.
   * Returns the new def.
   */
  activityKindOp(id: string, payload: unknown): Record<string, unknown> {
    const s = this.activityCard(id);
    const def = parseDef((s.props as { def: unknown }).def);
    const kind = def ? getKind(def.kind) : undefined;
    if (!def || !kind?.defAction) throw new BoardError('invalid_input', 'this activity kind has no definition ops');
    const op = kind.defAction.schema.safeParse(payload);
    if (!op.success) throw new BoardError('invalid_input', `bad op: ${op.error.issues.map((i) => `${i.path.join('.') || 'payload'}: ${i.message}`).join('; ').slice(0, 300)}`);
    let next: unknown;
    try {
      next = kind.defAction.apply(def, op.data);
    } catch (e) {
      throw new BoardError('invalid_input', e instanceof Error ? e.message : 'op failed');
    }
    const checked = kind.def.safeParse(next);
    if (!checked.success) throw new BoardError('invalid_input', 'the op would make the definition invalid');
    if (JSON.stringify(checked.data) !== JSON.stringify(def)) this.update({ id, props: { def: checked.data } });
    return checked.data as Record<string, unknown>;
  }

  /**
   * Export a card's stored results as a new frame to the right of the card: the kind's own layout,
   * or one sticky per result row. Returns the frame id and the number of shapes in it.
   */
  exportActivity(id: string, data?: unknown): { frameId: string; stickies: number } {
    const s = this.activityCard(id);
    const snap = readSnapshot(s.results);
    // `data`: uncapped results from a live session (kinds with fullResults), else the stored snapshot.
    const plan = snap ? planExport((s.props as { def: unknown }).def, data ?? snap.data) : null;
    if (!plan) throw new BoardError('invalid_input', 'no results to export');
    const b = bounds(s);
    const fx = b.x + b.w + EXPORT_OFFSET, fy = b.y;
    const [frameId] = this.create({ type: 'frame', x: fx, y: fy, props: { name: plan.frame.name.slice(0, 200) || 'Results', w: plan.frame.w, h: plan.frame.h } });
    const shapes = plan.shapes.slice(0, MAX_EXPORT_STICKIES);
    const ids = shapes.length
      ? this.create(shapes.map((sh) => ({ type: sh.type, x: fx + sh.x, y: fy + sh.y, parentId: frameId!, props: sh.props as Record<string, unknown> })))
      : [];
    return { frameId: frameId!, stickies: ids.length };
  }

  // ---------------- themes ----------------

  /** The theme library, with the board's current theme marked. */
  themes(): ThemeInfo[] {
    const cur = this.store.themeId();
    return THEMES.map((t) => ({ ...themeInfo(t), current: t.id === cur }));
  }

  /** What a new node is on this board (the app's double-click): theme default, sticky when the theme has none. */
  defaultNode(fallback: 'sticky' | 'geo' = 'sticky'): DefaultNode {
    const t = getTheme(this.store.themeId());
    // default-styles: the board's geo.geo layer plugs in after the theme layer.
    return defaultNodeOf(resolveNodeDefaults(themeNodeLayer(t)), fallback, hasGeoKind);
  }

  /** Board theme id. */
  theme(): string {
    return this.store.themeId();
  }

  /**
   * Set the board theme: everyone sees the new look and new shapes get its defaults.
   * applyToAll also restyles existing shapes (colors only with colors:true).
   */
  setTheme(id: string, opts: { applyToAll?: boolean; colors?: boolean; sizes?: boolean } = {}): { theme: string; restyled: string[] } {
    this.spend(1);
    if (this.store.setThemeId(String(id))) this.changed.add(BOARD_META_ID);
    const restyled = opts.applyToAll ? this.applyTheme({ colors: opts.colors, sizes: opts.sizes }) : [];
    return { theme: this.store.themeId(), restyled };
  }

  /**
   * Restyle shapes (all, or ids) to the board theme's defaults: text drops its own font (follows the
   * theme), colors reset with colors:true, font sizes reset to auto-fit with sizes:true. Locked shapes
   * are skipped. Returns changed ids.
   */
  applyTheme(opts: { ids?: string[]; colors?: boolean; sizes?: boolean } = {}): string[] {
    this.assertWritable();
    const theme = getTheme(this.store.themeId());
    const shapes = opts.ids ? opts.ids.map((id) => this.get(String(id))) : this.store.shapes();
    const patches: ShapePatch[] = [];
    for (const s of shapes) {
      if (s.isLocked) continue;
      const p = themePatch(s as { type: string; props: Record<string, unknown> }, theme, { colors: opts.colors === true, sizes: opts.sizes === true });
      if (!p) continue;
      for (const k of Object.keys(p)) if (p[k] === undefined) p[k] = null; // null clears an optional prop
      patches.push({ id: s.id, props: p });
    }
    return patches.length ? this.update(patches) : [];
  }

  /**
   * Defaults for new shapes: the theme's (skipped on the default theme, so classic creation stays
   * as it was) under the board's own default styles (on every theme).
   */
  private newShapeDefaults(): StyleDefaults {
    const id = this.store.themeId();
    return mergeStyleDefaults(id === DEFAULT_THEME_ID ? null : themeStyleDefaults(getTheme(id)), this.store.styleDefaults());
  }

  // ---------------- default styles ----------------

  /** The board's default styles for new shapes, the theme's under them, and the merged result. */
  defaultStyles(): { board: StyleDefaults; theme: StyleDefaults; effective: ResolvedStyleDefaults } {
    const theme = getTheme(this.store.themeId());
    const board = this.store.styleDefaults();
    return { board, theme: themeStyleDefaults(theme), effective: resolveStyleDefaults(theme, board) };
  }

  /**
   * Partial update of the board's default styles: a value sets a key, null clears a key,
   * a null type clears that type, null clears everything.
   */
  setDefaultStyles(styles: unknown): { board: StyleDefaults; effective: ResolvedStyleDefaults } {
    // Missing styles is a mistake, not a reset (null resets); same answer as the tool form.
    if (styles === undefined) throw new BoardError('invalid_input', 'pass styles (a partial update) or null to clear all');
    this.spend(1);
    let next: StyleDefaults;
    try {
      next = patchStyleDefaults(this.store.styleDefaults(), styles);
    } catch (e) {
      if (e instanceof z.ZodError || (e as Error | undefined)?.name === 'ZodError') {
        throw new BoardError('invalid_input', (e as z.ZodError).issues.map((x) => `${x.path.join('.') || 'styles'}: ${x.message}`).join('; '));
      }
      throw e;
    }
    // Pack shapes may not be loaded here; plain ids must be real built-ins (catches typos).
    const kind = next.geo?.geo;
    if (kind && !kind.includes('/') && !Shapes.hasShape(kind)) {
      throw new BoardError('invalid_input', `unknown shape kind "${kind}"; see list_shape_kinds`);
    }
    if (this.store.setStyleDefaults(next)) this.changed.add(BOARD_META_ID);
    const { board, effective } = this.defaultStyles();
    return { board, effective };
  }

  update(patch: ShapePatch | ShapePatch[]): string[] {
    const list = Array.isArray(patch) ? patch : [patch];
    this.spend(list.length);
    for (const p of list) this.checkDefEdit(p);
    return list.map((p) => { this.store.update(p); this.changed.add(p.id); return p.id; });
  }

  /** An activity def edit may change only live fields while the card is open or has answers (as the app's editor). */
  private checkDefEdit(p: ShapePatch) {
    const def = (p.props as { def?: unknown } | undefined)?.def;
    const cur = def === undefined ? undefined : this.store.get(String(p.id));
    if (cur?.type !== 'activity') return;
    const v = this.activityView(cur.id);
    const locked = lockedChanges((cur.props as { def?: unknown }).def, def, { open: v.state === 'open', respondents: v.respondents });
    if (locked.length) throw new BoardError('invalid_input', `${cur.id} has answers or is open: stop and reset it before changing ${locked.join(', ')}`);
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

  /**
   * Which coordinate an elbow's bend shifts (the app's elbowLayout), so a flip
   * negates the bend only when mirroring across it. Bound ends leave along
   * their side; legacy ends approximate the side facing the other end.
   */
  private elbowAxis(arrow: ShapeRecord, a0: Pt, b0: Pt, bend: number): 'x' | 'y' {
    const e = this.resolvedEnds(arrow, a0, b0);
    return elbowLayout(e.a, e.b, bend, e.da, e.db, e.boxes).axis;
  }

  /**
   * Resolved page ends of an arrow (bound ends at their anchors), the outward side
   * direction of each bound end, and the bound shapes' boxes. `a0`/`b0`: the stored ends.
   */
  private resolvedEnds(arrow: ShapeRecord, a0: Pt, b0: Pt): { a: Pt; b: Pt; da?: Pt; db?: Pt; boxes: ElbowBoxes; bound: { start?: string; end?: string } } {
    const bs = this.store.bindings().filter((x) => x.fromId === arrow.id);
    const end = (terminal: 'start' | 'end') => {
      const bd = bs.find((x) => x.terminal === terminal);
      const sh = bd && this.store.get(bd.toId);
      if (!bd || !sh) return null;
      const bx = bounds(sh), c = mid(bx);
      const p = { x: bx.x + bx.w * bd.normalizedAnchor.x, y: bx.y + bx.h * bd.normalizedAnchor.y };
      return {
        toId: bd.toId, c, box: bx, p: sh.rotation ? rot(p, c, sh.rotation) : p,
        dir: bd.isPrecise ? anchorDirection(bd.normalizedAnchor, sh.rotation, bx.w, bx.h) : null,
      };
    };
    const ea = end('start'), eb = end('end');
    const a = ea?.p ?? a0, b = eb?.p ?? b0;
    const same = !!ea && !!eb && ea.toId === eb.toId;
    // Legacy ends: the side the centre-to-other ray leaves through (aspect-aware, like the app's clip).
    const dirOf = (e: ReturnType<typeof end>, other: Pt): Pt | undefined => {
      if (!e) return undefined;
      if (e.dir) return e.dir;
      if (same) return undefined;
      return cardinal({ x: (other.x - e.c.x) / Math.max(e.box.w, 1), y: (other.y - e.c.y) / Math.max(e.box.h, 1) });
    };
    const da = dirOf(ea, b), db = dirOf(eb, a);
    return { a, b, da, db, boxes: { a: da && ea?.box, b: db && eb?.box }, bound: { start: ea?.toId, end: eb?.toId } };
  }

  /** Page points an elbow connector is drawn through (its hand-edited route, else the automatic one). */
  connectorRoute(arrowId: string): Pt[] {
    const s = this.get(String(arrowId));
    if (s.type !== 'arrow') throw new BoardError('invalid_input', `${s.id} is not an arrow`);
    const p = s.props as { kind?: string; bend?: number; route?: ManualRoute };
    const [a0, b0] = arrowEnds(s);
    const g = this.resolvedEnds(s, a0, b0);
    if (p.kind !== 'elbow') return [g.a, g.b];
    if (p.route && manualRouteFits(p.route, g.da, g.db)) return routeFromLanes(g.a, g.b, lanesToPage(p.route, { x: s.x, y: s.y }));
    return elbowLayout(g.a, g.b, Number(p.bend ?? 0), g.da, g.db, g.boxes).route;
  }

  /**
   * Shift segment `segment` (0 = the one leaving the start) of an elbow connector
   * sideways to `to`: the new x of a vertical segment, or y of a horizontal one.
   * Neighbours stretch, the ends stay attached; the first/last segment gets a
   * short jog at its end (the app's segment drag). Returns the new route.
   */
  moveConnectorSegment(arrowId: string, segment: number, to: number): Pt[] {
    const s = this.get(String(arrowId));
    if (s.type !== 'arrow' || (s.props as { kind?: string }).kind !== 'elbow') throw new BoardError('invalid_input', `${s.id} is not an elbow connector (kind: 'elbow')`);
    if (s.isLocked) throw new BoardError('locked', `${s.id} is locked; unlock it first with isLocked:false`);
    const route = this.connectorRoute(s.id);
    if (!Number.isInteger(segment) || segment < 0 || segment > route.length - 2) {
      throw new BoardError('invalid_input', `segment must be 0..${route.length - 2}`);
    }
    if (typeof to !== 'number' || !Number.isFinite(to) || Math.abs(to) > WORLD_LIMIT) throw new BoardError('invalid_input', 'to must be a finite coordinate');
    const drag = beginSegmentDrag(route, segment);
    if (!drag) throw new BoardError('invalid_input', 'this connector has no straight segments to move');
    if (drag.route.lanes.length > MAX_ROUTE_LANES) throw new BoardError('limit_exceeded', `a route has at most ${MAX_ROUTE_LANES} inner segments`);
    const lanes = [...drag.route.lanes];
    lanes[drag.lane] = to;
    this.update({ id: s.id, props: { route: lanesFromPage({ axis: drag.route.axis, lanes }, { x: s.x, y: s.y }) } });
    return this.connectorRoute(s.id);
  }

  /**
   * Bound arrow between two shapes. `ends` picks where each end touches (side, 'auto' or {x,y}); default: facing side midpoints.
   * `opts.skipExisting`: when an arrow already links the two (either way), return its id instead of adding another.
   */
  connect(fromId: string, toId: string, props: Record<string, unknown> = {}, ends: ConnectEnds = {}, opts: { skipExisting?: boolean } = {}): string {
    if (opts?.skipExisting) {
      const found = this.linkBetween(fromId, toId);
      if (found) return found;
    }
    this.spend(1);
    const a = this.store.connect(fromId, toId, applyStyleDefaults('arrow', props ?? {}, this.newShapeDefaults()), ends ?? {});
    this.changed.add(a.id);
    return a.id;
  }

  /** Chain shapes with bound arrows: ids[0] -> ids[1] -> …; pairs already linked (either way) are skipped unless skipExisting is false. */
  connectSequence(ids: string[], opts: { order?: 'given' | 'auto'; skipExisting?: boolean; props?: Record<string, unknown> } = {}):
    { arrows: string[]; skipped: Array<{ from: string; to: string; existing: string }> } {
    const o = opts ?? {};
    const list = this.uniqueIds(ids, 2);
    if (list.length > MAX_CONNECT_NODES) throw new BoardError('invalid_input', `at most ${MAX_CONNECT_NODES} shapes`);
    if (o.order !== undefined && o.order !== 'given' && o.order !== 'auto') throw new BoardError('invalid_input', "order must be 'given' or 'auto'");
    const nodes = list.map((id) => {
      const s = this.get(id);
      if (s.type === 'arrow' || s.type === 'draw') throw new BoardError('invalid_input', `${id} is a ${s.type}; arrows attach to shapes`);
      return { id, box: bounds(s), rotation: s.rotation || 0 };
    });
    const ordered = o.order === 'auto' ? orderNodes(nodes) : nodes;
    const existing = o.skipExisting === false ? [] : this.existingLinks(new Set(list));
    const plan = planConnections(ordered, existing);
    // All or nothing: check every limit before the first write.
    this.assertWritable();
    this.store.assertRoom(plan.create.length * 3);
    this.spend(plan.create.length);
    const arrows = plan.create.map((l) => {
      const a = this.store.connect(l.from, l.to, o.props ?? {}, { from: l.fromSide, to: l.toSide });
      this.changed.add(a.id);
      return a.id;
    });
    return { arrows, skipped: plan.skipped };
  }

  /** Id of an arrow bound to both shapes (either direction), if any. */
  linkBetween(aId: string, bId: string): string | undefined {
    this.get(aId); this.get(bId);
    return this.existingLinks(new Set([String(aId), String(bId)]))[0]?.arrowId;
  }

  /** Arrows with both ends on shapes in `ids` (two different ones). Uncapped, unlike connections(). */
  private existingLinks(ids: ReadonlySet<string>): ExistingLink[] {
    const ends = new Map<string, { start?: string; end?: string }>();
    for (const b of this.store.bindings()) {
      const e = ends.get(String(b.fromId)) ?? {};
      e[b.terminal] = String(b.toId);
      ends.set(String(b.fromId), e);
    }
    const out: ExistingLink[] = [];
    for (const [arrowId, e] of ends) {
      if (e.start && e.end && e.start !== e.end && ids.has(e.start) && ids.has(e.end)) out.push({ arrowId, from: e.start, to: e.end });
    }
    return out;
  }

  /** Move where one end of a connector touches its shape (the app's drag-along-edge). Returns the new anchor. */
  setConnectionAnchor(arrowId: string, terminal: 'start' | 'end', anchor: AnchorInput): { x: number; y: number } {
    this.spend(1);
    const r = this.store.setConnectionAnchor(String(arrowId), terminal, anchor);
    // A moved end re-routes automatically, like the app.
    const a = this.store.get(String(arrowId));
    if (a && (a.props as { route?: unknown }).route) this.store.update({ id: a.id, props: { route: null } });
    this.changed.add(String(arrowId));
    return r;
  }

  /** Available geo shape kinds (no board access). */
  shapeKinds(q: { query?: string; category?: string } = {}): ShapeKind[] {
    return shapeKinds({ query: typeof q.query === 'string' ? q.query.slice(0, 200) : undefined, category: typeof q.category === 'string' ? q.category : undefined });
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
   * Restore shapes' natural aspect ratio (the ratio they get when placed with a click; the app's
   * "Reset aspect ratio"). Keeps each center and longer side. Skips locked shapes, shapes without a
   * fixed ratio (text, arrows, drawings, frames, GIFs) and ones already at it. Returns changed ids.
   */
  resetAspect(ids: string | string[]): string[] {
    const list = (Array.isArray(ids) ? ids : [ids]).map(String);
    const patches: ShapePatch[] = [];
    for (const s of list.map((id) => this.get(id))) {
      const b = s.isLocked ? null : resetAspectBox(s);
      if (b) patches.push({ id: s.id, x: b.x, y: b.y, props: { w: b.w, h: b.h } } as ShapePatch);
    }
    return patches.length ? this.update(patches) : [];
  }

  /**
   * Add a copy of a sticky or shape beside it, joined by a bound arrow (the app's hover dots).
   * Skips over occupied spots in that direction. Returns the new shape and arrow ids.
   */
  next(fromId: string, dir: NextDir, opts: { text?: string; props?: Record<string, unknown>; arrow?: Record<string, unknown>; mode?: PlaceMode } = {}): { id: string; arrow: string } {
    const src = this.get(String(fromId));
    if (src.type !== 'sticky' && src.type !== 'geo') throw new BoardError('invalid_input', 'next() works on stickies and geo shapes');
    if (!(CONNECTION_SIDES as readonly string[]).includes(dir)) throw new BoardError('invalid_input', "dir must be 'top', 'right', 'bottom' or 'left'");
    const mode = opts.mode;
    if (mode !== undefined && mode !== 'chain' && mode !== 'fork') throw new BoardError('invalid_input', "mode must be 'chain' or 'fork'");
    const occupied = this.store.shapes().filter((o) => o.id !== src.id && o.type !== 'arrow' && o.type !== 'frame').map(bounds);
    const box = placeNext(bounds(src), dir, occupied, { mode });
    const props = { ...(src.props as Record<string, unknown>), text: opts.text ?? '', ...(opts.props ?? {}) };
    const parentId = this.frameAtPoint({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, src.parentId);
    const [id] = this.create({ type: src.type, x: box.x, y: box.y, parentId, props });
    const arrow = this.connect(src.id, id!, opts.arrow ?? {}, { from: dir, to: OPPOSITE_SIDE[dir] });
    return { id: id!, arrow };
  }

  /**
   * Add a shape at a loose (unattached) arrow end and attach the arrow to it (the app's "+" on an
   * arrow end). Copies the shape at the other end (geo or sticky, no text) unless type/geo is given;
   * otherwise the board's default node (theme), else a default geo. Skips occupied spots along the arrow's direction.
   */
  addShapeAtArrowEnd(arrowId: string, opts: ArrowEndShapeOptions = {}): { id: string; terminal: 'start' | 'end' } {
    this.assertWritable();
    const arrow = this.get(String(arrowId));
    if (arrow.type !== 'arrow') throw new BoardError('invalid_input', `${arrow.id} is not an arrow`);
    if (arrow.isLocked) throw new BoardError('locked', `${arrow.id} is locked; unlock it first with isLocked:false`);
    const o = opts ?? {};
    if (o.terminal !== undefined && o.terminal !== 'start' && o.terminal !== 'end') throw new BoardError('invalid_input', "terminal must be 'start' or 'end'");
    if (o.type !== undefined && o.type !== 'geo' && o.type !== 'sticky') throw new BoardError('invalid_input', "type must be 'geo' or 'sticky'");
    const [a0, b0] = arrowEnds(arrow);
    const ends = this.resolvedEnds(arrow, a0, b0);
    // Any binding holds its end, even one whose shape is gone (the app shows no "+" there either).
    const held = new Map(this.store.bindings().filter((x) => x.fromId === arrow.id).map((x) => [x.terminal, x.toId]));
    const stale = (t: 'start' | 'end') => (held.has(t) && !ends.bound[t] ? ` (bound to ${held.get(t)}, which no longer exists)` : '');
    const terminal = o.terminal ?? (!held.has('end') ? 'end' : !held.has('start') ? 'start' : null);
    if (!terminal) throw new BoardError('invalid_input', `both ends of ${arrow.id} are already connected${stale('end') || stale('start')}`);
    if (held.has(terminal)) throw new BoardError('invalid_input', `the ${terminal} of ${arrow.id} is already connected${stale(terminal)}`);
    this.store.assertRoom(2);
    // Template: the shape at the other end, unless the caller picked a type.
    const otherId = ends.bound[terminal === 'end' ? 'start' : 'end'];
    const other = otherId ? this.store.get(otherId) : undefined;
    const copy = !o.type && o.geo === undefined && (other?.type === 'geo' || other?.type === 'sticky') ? other : undefined;
    // Nothing to copy and no type/kind given: the board's default node (theme), geo when the theme names none (same as the app).
    const node = !copy && !o.type && o.geo === undefined ? this.defaultNode('geo') : null;
    const type: 'geo' | 'sticky' = copy ? (copy.type as 'geo' | 'sticky') : o.type ?? node?.type ?? 'geo';
    let props: Record<string, unknown> = {
      ...(copy ? (copy.props as Record<string, unknown>) : {}),
      ...(node?.type === 'geo' ? { geo: node.geo } : {}),
      ...(o.geo !== undefined ? { geo: o.geo } : {}),
      ...(o.props ?? {}),
      text: o.text ?? '',
    };
    if (!copy) {
      props = applyStyleDefaults(type, props, this.newShapeDefaults());
    }
    const full = parseProps(type, props);
    const size = { w: Number(full.w), h: Number(full.h) };
    const tip = terminal === 'end' ? ends.b : ends.a;
    const p = arrow.props;
    // Elbow: the drawn route (a hand-edited one included), as the app does.
    const aim = p.kind === 'elbow' ? routeAim(this.connectorRoute(arrow.id), terminal) : arrowEndAim(p.kind, ends.a, ends.b, p.bend, terminal, ends.da, ends.db, ends.boxes);
    const side = arrowEndSide(aim, tip, terminal);
    const box = arrowEndBox(tip, side, size, this.store.shapes().filter((s) => s.type !== 'arrow' && s.type !== 'frame').map(bounds));
    const parentId = this.frameAtPoint({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    const [id] = this.create({ type, x: box.x, y: box.y, parentId, props });
    const facing = OPPOSITE_SIDE[side];
    this.spend(1);
    this.store.bindTerminal(arrow.id, terminal, id!, SIDE_ANCHORS[facing]);
    const contact = sideMidpoint(box, facing);
    const cur = arrow.props[terminal];
    const rel = { x: contact.x - arrow.x, y: contact.y - arrow.y };
    // Keep the stored end at the contact, so the arrow stays put if the binding is removed later.
    if (Math.abs(cur.x - rel.x) > 1e-6 || Math.abs(cur.y - rel.y) > 1e-6) this.update({ id: arrow.id, props: { [terminal]: rel } });
    this.changed.add(arrow.id);
    return { id: id!, terminal };
  }

  /**
   * Build a structure from a text command, the same commands as the app's "/" bar
   * (e.g. "#swimlane vertical, Design, Build, Ship"). x,y = top-left; default: inside
   * `parentId`'s frame if given, else 120px right of the board's content (top aligned),
   * or 0,0 on an empty board. A missing x or y alone takes the default's.
   * Returns new ids in plan order, plan refs -> ids, link arrow ids and warnings.
   */
  command(line: string, opts: { x?: number; y?: number; parentId?: string } = {}):
    { ids: string[]; refs: Record<string, string>; arrows: string[]; warnings: string[] } {
    const o = opts ?? {};
    const r = planCommand(String(line ?? ''));
    if (!r.ok) throw new BoardError('invalid_input', r.errors.map((e) => e.message).join('; '));
    for (const k of ['x', 'y'] as const) {
      if (o[k] !== undefined && !(typeof o[k] === 'number' && Number.isFinite(o[k]))) throw new BoardError('invalid_input', `${k} must be a number`);
    }
    const parentId = o.parentId !== undefined ? String(o.parentId) : undefined;
    let origin = { x: 0, y: 0 };
    const parent = parentId ? this.store.get(parentId) : undefined;
    if (parent) {
      // Inside the target frame, below its title, so the result doesn't sit outside its own parent.
      const pb = bounds(parent);
      origin = { x: pb.x + 40, y: pb.y + 60 };
    } else {
      const b = this.summary().bounds;
      if (b) origin = { x: b.x + b.w + 120, y: b.y };
    }
    origin = { x: o.x ?? origin.x, y: o.y ?? origin.y };
    const refs: Record<string, string> = {};
    const ids: string[] = [];
    let geoKind: string | undefined;
    for (const s of r.plan.shapes) {
      const props = { ...s.props };
      if (s.type === 'geo' && !('geo' in props)) {
        // "node": the board theme's default shape kind.
        if (!geoKind) {
          const n = this.defaultNode();
          geoKind = n.type === 'geo' ? n.geo : resolveNodeDefaults(themeNodeLayer(getTheme(this.store.themeId()))).geo;
        }
        props.geo = geoKind;
      }
      const [id] = this.create({
        type: s.type, x: origin.x + s.x, y: origin.y + s.y,
        parentId: s.parent ? refs[s.parent] : parentId,
        props,
      });
      refs[s.ref] = id!;
      ids.push(id!);
    }
    const arrows = r.plan.links.map((l) => this.connect(refs[l.from]!, refs[l.to]!, l.props ?? {}, { from: l.fromSide, to: l.toSide }));
    return { ids, refs, arrows, warnings: r.warnings.map((w) => w.message) };
  }

  /** The text command list with parameters (no board access). */
  commands(): CommandInfo[] {
    return describeCommands();
  }

  /**
   * Frame under a page point: `prefer` if it contains it, else the smallest one that does.
   * Skips frames private mode hides from this agent (as the app's frameAt does).
   */
  private frameAtPoint(p: { x: number; y: number }, prefer?: string): string | undefined {
    const tag = this.store.privateTag;
    const mode = tag ? new CollabDoc(this.store.doc).privateMode() : null;
    const inside = (f: ShapeRecord) => {
      if (tag && isHiddenPrivate(f.meta, mode, tag.key)) return false;
      const b = bounds(f);
      return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    };
    const pref = prefer && !prefer.startsWith('page:') ? this.store.get(prefer) : undefined;
    if (pref?.type === 'frame' && inside(pref)) return pref.id;
    let best: ShapeRecord | undefined, area = Infinity;
    for (const f of this.store.shapes()) {
      if (f.type !== 'frame' || !inside(f)) continue;
      const b = bounds(f);
      if (b.w * b.h < area) (best = f), (area = b.w * b.h);
    }
    return best?.id;
  }

  /**
   * The app's fast build in one call: chain by default, `branch` makes the current
   * shape a fork point (this and later steps attach to it, stacked), `from` jumps
   * back to the start or an earlier step's shape and clears the fork.
   * A step that fails after earlier ones were made throws a BoardError with `partial` (their
   * ids); the message names how many and the last node. They stay unless the run is undone
   * (a failed write tool call keeps none of them).
   */
  flow(fromId: string, steps: FlowStep[], opts: { arrow?: Record<string, unknown> } = {}): { nodes: string[]; arrows: string[] } {
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_FLOW_STEPS) {
      throw new BoardError('invalid_input', `steps must be an array of 1 to ${MAX_FLOW_STEPS} steps`);
    }
    const start = this.get(String(fromId)).id;
    const nodes: string[] = [], arrows: string[] = [];
    let current = start;
    let fork: string | null = null;
    const one = (step: FlowStep, i: number) => {
      if (!step || typeof step !== 'object') throw new BoardError('invalid_input', `step ${i}: must be an object`);
      if (step.from !== undefined) {
        if (step.from === 'start') current = start;
        else if (Number.isInteger(step.from) && (step.from as number) >= 0 && (step.from as number) < i) current = nodes[step.from as number]!;
        else throw new BoardError('invalid_input', `step ${i}: from must be 'start' or an earlier step index`);
        fork = null;
      }
      if (step.branch) fork = current;
      const r = this.next(fork ?? current, step.dir, { text: step.text, props: step.props, arrow: opts.arrow, mode: fork ? 'fork' : 'chain' });
      nodes.push(r.id);
      arrows.push(r.arrow);
      current = r.id;
    };
    steps.forEach((step, i) => {
      try {
        one(step, i);
      } catch (e) {
        if (!i) throw e;
        const partial = { nodes: [...nodes], arrows: [...arrows] };
        if (!(e instanceof BoardError)) throw Object.assign(e as object, { partial });
        throw Object.assign(new BoardError(e.code, `${e.message} (steps 0-${i - 1} were made first; last node ${nodes[i - 1]})`), { partial });
      }
    });
    return { nodes, arrows };
  }


  /** Bulk-create stickies in a grid. One sticky per text. */
  stickies(texts: string[], opts: { x?: number; y?: number; cols?: number; gap?: number; color?: string; parentId?: string } = {}): string[] {
    if (!Array.isArray(texts)) throw new BoardError('invalid_input', 'texts must be an array of strings');
    const cols = Math.max(1, Math.min(50, opts.cols ?? Math.ceil(Math.sqrt(texts.length))));
    const d = this.newShapeDefaults().sticky;
    const gap = opts.gap ?? 20, w = d?.w ?? 200, h = d?.h ?? 200;
    return this.create(texts.map((t, i) => ({
      type: 'sticky' as const,
      x: (opts.x ?? 0) + (i % cols) * (w + gap),
      y: (opts.y ?? 0) + Math.floor(i / cols) * (h + gap),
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
    return this.organize(ids, { op: 'align', kind }).updated;
  }

  /** Equal gaps between shapes along x or y; the outermost two stay put. */
  distribute(ids: string[], axis: 'x' | 'y'): string[] {
    return this.organize(ids, { op: 'distribute', axis }).updated;
  }

  /** Snap shapes into a grid, keeping their reading order and the typical existing gap. */
  tidy(ids: string[], opts: { gap?: number; cols?: number } = {}): OrganizeResult {
    const o = opts ?? {};
    return this.organize(ids, { op: 'tidy', gap: o.gap, cols: o.cols });
  }

  /** Arrange shapes joined by arrows into a flow (default right). Resets bends; arrow ends face the flow. */
  layout(ids: string[], opts: { direction?: LayoutDirection; rankGap?: number; nodeGap?: number } = {}): OrganizeResult {
    const o = opts ?? {};
    return this.organize(ids, { op: 'layout', direction: o.direction ?? 'right', rankGap: o.rankGap, nodeGap: o.nodeGap });
  }

  /**
   * Align, distribute, tidy or layout, with the app's math (packages/schema layout.ts):
   * locked shapes and connected arrows are skipped, frames carry their children,
   * groups among other shapes move as one block, and shapes that land in or leave
   * a frame are reparented.
   */
  organize(ids: string[], o: LayoutOp): OrganizeResult {
    const op = o?.op;
    if (op !== 'align' && op !== 'distribute' && op !== 'tidy' && op !== 'layout') throw new BoardError('invalid_input', `unknown op ${String(op)}`);
    if (op === 'align' && !ALIGN_KINDS.includes(o.kind)) throw new BoardError('invalid_input', `unknown align ${String(o.kind)}`);
    if (op === 'distribute' && o.axis !== 'x' && o.axis !== 'y') throw new BoardError('invalid_input', 'axis must be x or y');
    if (op === 'layout' && o.direction !== 'right' && o.direction !== 'down') throw new BoardError('invalid_input', 'direction must be right or down');
    const min = LAYOUT_MIN[op];
    const list = this.uniqueIds(ids, min).map((id) => this.get(id));
    const byArrow = new Map<string, Binding[]>();
    for (const b of this.store.bindings()) {
      const l = byArrow.get(b.fromId);
      if (l) l.push(b); else byArrow.set(b.fromId, [b]);
    }
    const items = list.map((s): LayoutItem => ({
      id: s.id,
      box: this.layoutBox(s),
      parentId: s.parentId,
      ancestorIds: this.ancestorIds(s),
      locked: s.isLocked,
      groupId: groupOf(s),
      boundArrow: s.type === 'arrow' && byArrow.has(s.id),
    }));
    const set = collectUnits(items);
    if (set.units.length < min) {
      throw new BoardError('invalid_input', `needs at least ${min} movable shapes (locked shapes and connected arrows are skipped)`);
    }
    let moves: LayoutMove[];
    const extra: ShapePatch[] = [];
    const anchors: Array<[string, { x: number; y: number }]> = [];
    switch (o.op) {
      case 'align': moves = alignMoves(set.units, o.kind); break;
      case 'distribute': moves = distributeMoves(set.units, o.axis); break;
      case 'tidy': moves = tidyMoves(set.units, { gap: gapOpt(o.gap, 'gap'), cols: gapOpt(o.cols, 'cols') }); break;
      case 'layout': {
        const { edges, arrows } = this.layoutEdges(set, byArrow);
        if (!edges.length) {
          throw new BoardError('invalid_input', 'layout needs at least one arrow connecting two of the shapes; use tidy for unconnected shapes');
        }
        const r = layoutMoves(set.units, edges, { direction: o.direction, rankGap: gapOpt(o.rankGap, 'rankGap'), nodeGap: gapOpt(o.nodeGap, 'nodeGap') });
        moves = r.moves;
        const live = arrows.filter((l) => !l.arrow.isLocked);
        for (const { arrow } of live) {
          const route = resetRoutePatch(arrow);
          if (route) extra.push(route);
        }
        // Skip pinned ends in layoutArrowPlan if the keep-connection-points work adds a flag.
        for (const { binding, anchor } of layoutArrowPlan(live, r.ranks, o.direction)) {
          anchors.push([binding.id, anchor]);
          this.changed.add(binding.fromId);
        }
        break;
      }
    }
    return { updated: this.applyMoves(set, moves, extra, anchors), skipped: set.skipped };
  }

  /**
   * Box arrange measures, as the app's `geom.box`: arrows by their drawn route
   * (curve or elbow included), rotation ignored where the app ignores it.
   */
  private layoutBox(s: ShapeRecord): Bounds {
    if (s.type === 'arrow') {
      const p = s.props as { kind?: string; bend?: number };
      const [a, b] = arrowEnds(s);
      const pts = p.kind === 'elbow' ? this.connectorRoute(s.id) : p.kind === 'curved' ? curvePoints(a, b, Number(p.bend ?? 0)) : [a, b];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    const flat = s.type === 'frame' || s.type === 'embed' || s.type === 'activity' || s.type === 'joincard';
    return rotatedAabb(bounds(s), flat ? 0 : s.rotation);
  }

  /** Parent chain, nearest first (stops at the page). */
  private ancestorIds(s: ShapeRecord): string[] {
    const out: string[] = [];
    for (let p: string | undefined = s.parentId; p && !out.includes(p); p = this.store.get(p)?.parentId) out.push(p);
    return out;
  }

  /** Arrows bound at both ends to two different units (frame children count as their frame). */
  private layoutEdges(set: UnitSet, byArrow: Map<string, Binding[]>) {
    const owner = new Map<string, string>();
    for (const [unit, members] of set.members) {
      for (const m of members) for (const id of this.descendants(m)) if (!owner.has(id)) owner.set(id, unit);
    }
    return layoutArrows([...byArrow.values()].flat(), (id) => owner.get(id), (id) => {
      const arrow = this.store.get(id);
      return arrow?.type === 'arrow' ? arrow : undefined;
    });
  }

  /** The id and every shape inside it (frames can hold frames). */
  private descendants(id: string): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      out.push(cur);
      for (const c of this.store.children(cur)) stack.push(c.id);
    }
    return out;
  }

  /** Same order as the app: positions and arrow patches, then frame reparenting. Returns written ids. */
  private applyMoves(set: UnitSet, moves: LayoutMove[], extra: ShapePatch[], anchors: Array<[string, { x: number; y: number }]>): string[] {
    const patches: ShapePatch[] = [];
    const topLevel: string[] = [];
    const moved = new Set<string>();
    for (const { id, dx, dy } of moves) {
      if (!dx && !dy) continue;
      for (const member of set.members.get(id) ?? [id]) {
        topLevel.push(member);
        for (const sid of this.descendants(member)) {
          const r = this.store.get(sid);
          if (!r || r.isLocked || moved.has(sid)) continue;
          moved.add(sid);
          patches.push({ id: sid, x: r.x + dx, y: r.y + dy });
        }
      }
    }
    const written = new Set(this.update([...patches, ...extra]));
    this.spend(anchors.length);
    for (const [bid, a] of anchors) this.store.setAnchor(bid, a);
    // Reparent shapes whose center now sits in (or outside) a frame, like a drag in the app.
    const frames = this.store.shapes().filter((f) => f.type === 'frame' && !moved.has(f.id))
      .sort((a, b) => (a.index < b.index ? 1 : a.index > b.index ? -1 : 0));
    const re: ShapePatch[] = [];
    for (const id of topLevel) {
      const s = this.store.get(id);
      if (!s || s.type === 'frame' || moved.has(s.parentId) || !moved.has(id)) continue;
      const c = mid(bounds(s));
      const f = frames.find((fr) => { const b = bounds(fr); return c.x >= b.x && c.y >= b.y && c.x <= b.x + b.w && c.y <= b.y + b.h; });
      const parentId = f?.id ?? DEFAULT_PAGE;
      if (parentId !== s.parentId) re.push({ id, parentId });
    }
    for (const id of this.update(re)) written.add(id);
    return [...written];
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

  // ---------------- rotate & flip (the app's right-click "Rotate & flip") ----------------

  /**
   * Turn shapes by `degrees` (clockwise) around the center of all of them, like the app.
   * Frames and locked shapes are skipped. Returns changed ids.
   */
  rotate(ids: string[], degrees: number): string[] {
    const d = num(degrees, 'degrees');
    const items = this.turnable(ids);
    const pivot = pivotOf(items);
    const t = d * DEG;
    return this.update(items.map((s): ShapePatch => {
      if (s.type === 'arrow') {
        const [a, b] = arrowEnds(s);
        const patch = arrowPatch(s.id, rot(a, pivot, t), rot(b, pivot, t));
        // A hand-edited elbow route doesn't survive a turn: back to automatic.
        if ((s.props as { route?: unknown }).route) patch.props!.route = null;
        return patch;
      }
      const c = mid(bounds(s));
      const nc = rot(c, pivot, t);
      return { id: s.id, x: s.x + nc.x - c.x, y: s.y + nc.y - c.y, rotation: normRad(s.rotation + t) };
    }));
  }

  /** Set each shape's own rotation to `degrees` (0 = upright); centers stay put. Skips frames, arrows, locked. */
  setRotation(ids: string[], degrees: number): string[] {
    const r = normRad(num(degrees, 'degrees') * DEG);
    return this.update(this.turnable(ids).filter((s) => s.type !== 'arrow').map((s) => ({ id: s.id, rotation: r })));
  }

  /**
   * Mirror shapes left-right (horizontal) or top-bottom (vertical) across their combined
   * center, like the app. Geo shapes and icons mirror their drawing (props.flipX / flipY),
   * pen strokes their points, arrows their ends; text is never mirrored.
   */
  flip(ids: string[], axis: 'horizontal' | 'vertical'): string[] {
    if (axis !== 'horizontal' && axis !== 'vertical') throw new BoardError('invalid_input', 'axis must be horizontal or vertical');
    const h = axis === 'horizontal';
    const items = this.turnable(ids);
    const pivot = pivotOf(items);
    const mirror = (p: Pt): Pt => (h ? { x: 2 * pivot.x - p.x, y: p.y } : { x: p.x, y: 2 * pivot.y - p.y });
    const flipped = new Set<string>();
    const out = this.update(items.map((s): ShapePatch => {
      const p = s.props as Record<string, unknown>;
      if (s.type === 'arrow') {
        const [a, b] = arrowEnds(s);
        const patch = arrowPatch(s.id, mirror(a), mirror(b));
        const bend = Number(p.bend ?? 0), dx = b.x - a.x, dy = b.y - a.y;
        if (p.kind === 'curved') patch.props!.bend = -(bend !== 0 ? bend : Math.hypot(dx, dy) * 0.25);
        else if (p.kind === 'elbow' && (this.elbowAxis(s, a, b, bend) === 'x') === h) patch.props!.bend = -bend;
        if (p.route) {
          // Mirror a hand-edited route's lanes (page space), relative to the new origin.
          const abs = lanesToPage(p.route as ManualRoute, { x: s.x, y: s.y });
          patch.props!.route = lanesFromPage(mapLanes(abs, (x) => mirror({ x, y: 0 }).x, (y) => mirror({ x: 0, y }).y), mirror(a));
        }
        return patch;
      }
      flipped.add(s.id);
      const c = mid(bounds(s));
      const nc = mirror(c);
      const patch: ShapePatch = { id: s.id, x: s.x + nc.x - c.x, y: s.y + nc.y - c.y };
      if (s.rotation) patch.rotation = normRad(-s.rotation);
      if (s.type === 'geo' || s.type === 'icon') {
        const key = h ? 'flipX' : 'flipY';
        patch.props = { [key]: p[key] ? null : true };
      } else if (s.type === 'draw') {
        const lc = { x: c.x - s.x, y: c.y - s.y };
        patch.props = {
          points: (p.points as Array<[number, number, number]>).map(([x, y, pr]) => (h ? [2 * lc.x - x, y, pr] : [x, 2 * lc.y - y, pr])),
        };
      }
      return patch;
    }));
    // Bound arrow ends keep pointing at the same spot on a flipped shape.
    for (const b of this.store.bindings()) {
      if (!flipped.has(b.toId)) continue;
      const a = b.normalizedAnchor;
      this.store.setAnchor(b.id, h ? { x: 1 - a.x, y: a.y } : { x: a.x, y: 1 - a.y });
    }
    return out;
  }

  /** Shapes rotate/flip change: frames and locked shapes are skipped; at least one must remain. */
  private turnable(ids: string[]): ShapeRecord[] {
    const list = this.uniqueIds(ids, 1).map((id) => this.get(id)).filter((s) => !s.isLocked && s.type !== 'frame' && s.type !== 'embed');
    if (!list.length) throw new BoardError('invalid_input', 'nothing to turn: frames, embeds and locked shapes don\'t rotate or flip');
    return list;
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
  if (typeof p.emoji === 'string') o.emoji = p.emoji;
  if (s.type === 'gif' && typeof p.alt === 'string' && p.alt) o.text = p.alt;
  if (s.type === 'embed') {
    o.text = [s.props.title, embedSiteName(s.props.source)].filter(Boolean).join(' · ');
    o.link = embedOpenUrl(s.props.source);
  }
  if (typeof p.color === 'string') o.color = p.color;
  if (typeof p.geo === 'string') o.geo = p.geo;
  if (s.type === 'frame' || s.type === 'icon') o.name = String(p.name ?? '');
  if (s.type === 'activity') {
    const def = (p.def ?? {}) as Record<string, unknown>;
    const title = cleanText(def.title, MAX_ACTIVITY_TITLE);
    if (title) o.text = title;
    if (typeof def.kind === 'string') o.kind = def.kind;
  }
  if (s.type === 'joincard') o.name = 'Join instructions';
  if (s.type === 'icon' && typeof p.pack === 'string') o.pack = `${p.pack}/${String(p.shape ?? '')}`;
  if (s.type === 'icon' && typeof p.fill === 'string' && p.fill !== 'none') o.fill = p.fill;
  if (!s.parentId.startsWith('page:')) o.parentId = s.parentId;
  if (s.isLocked) o.locked = true;
  if (s.rotation && s.type !== 'arrow' && s.type !== 'frame' && s.type !== 'embed') o.rotation = Math.round((normRad(s.rotation) / DEG) * 100) / 100;
  if (p.flipX === true) o.flipX = true;
  if (p.flipY === true) o.flipY = true;
  const g = groupOf(s);
  if (g) o.groupId = g;
  if (typeof p.link === 'string' && p.link) o.link = p.link;
  return o;
}

interface Pt { x: number; y: number }
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
function num(n: unknown, name: string): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e6) throw new BoardError('invalid_input', `${name} must be a finite number`);
  return n;
}
/** Radians in [0, 2π); exact 45° steps stay exact (same as the app). */
function normRad(r: number): number {
  let out = ((r % TAU) + TAU) % TAU;
  const k = Math.round(out / (Math.PI / 4));
  if (Math.abs(out - (k * Math.PI) / 4) < 1e-9) out = ((k * Math.PI) / 4) % TAU;
  return out;
}
const mid = (b: Bounds): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
function rot(p: Pt, c: Pt, r: number): Pt {
  const cos = Math.cos(r), sin = Math.sin(r), dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}
function arrowEnds(s: ShapeRecord): [Pt, Pt] {
  const p = s.props as { start: Pt; end: Pt };
  return [{ x: s.x + p.start.x, y: s.y + p.start.y }, { x: s.x + p.end.x, y: s.y + p.end.y }];
}
function arrowPatch(id: string, a: Pt, b: Pt): ShapePatch {
  return { id, x: a.x, y: a.y, props: { start: { x: 0, y: 0 }, end: { x: b.x - a.x, y: b.y - a.y } } };
}
/** Center of the shapes' combined (rotated) outline: the app's selection frame. */
function pivotOf(list: ShapeRecord[]): Pt {
  const pts: Pt[] = [];
  for (const s of list) {
    if (s.type === 'arrow') { pts.push(...arrowEnds(s)); continue; }
    const b = bounds(s), c = mid(b);
    for (const p of [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }]) {
      pts.push(s.rotation ? rot(p, c, s.rotation) : p);
    }
  }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Single place that clears an arrow's manual route (auto-layout). If elbow segment
 * offsets land (in-flight elbow work), clear them here too.
 */
function resetRoutePatch(arrow: ShapeRecord): ShapePatch | null {
  return (arrow.props as { bend?: number }).bend !== 0 ? { id: arrow.id, props: { bend: 0 } } : null;
}

/** Page points of a curved arrow, as the app's arrowRoute draws it (32 steps of a quadratic). */
function curvePoints(a: Pt, b: Pt, bend: number): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return [a, b];
  const off = bend !== 0 ? bend : len * 0.25;
  const c = { x: (a.x + b.x) / 2 + (-dy / len) * off * 2, y: (a.y + b.y) / 2 + (dx / len) * off * 2 };
  const pts: Pt[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32, u = 1 - t;
    pts.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
  }
  return pts;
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
  const embed = s.type === 'embed' ? [s.props.title, embedSiteName(s.props.source)] : [];
  const title = s.type === 'activity' ? (p.def as Record<string, unknown> | undefined)?.title : undefined;
  return [p.text, p.name, p.emoji, p.alt, title, ...embed].filter((v) => typeof v === 'string').join(' ');
}
function intersects(a: Bounds, b: Bounds) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}
function round(b: Bounds): Bounds {
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
}

/**
 * Participant keys never leave the server: per-player lists (quiz `scores`, leaderboard `rows`)
 * lose `key`, capped at 50; with `me`, `you` marks the caller's own entry.
 */
export function withoutParticipantKeys(results: unknown, me?: string): unknown {
  if (!results || typeof results !== 'object' || Array.isArray(results)) return results;
  const res = { ...(results as Record<string, unknown>) };
  for (const f of ['scores', 'rows']) {
    const list = res[f];
    if (!Array.isArray(list)) continue;
    res[f] = list.slice(0, 50).map((x) => {
      if (!x || typeof x !== 'object' || !('key' in x)) return x;
      const { key, ...rest } = x as { key: unknown } & Record<string, unknown>;
      return me === undefined ? rest : { ...rest, you: key === me };
    });
  }
  return res;
}

/** A shape record as tools return it: an activity card's stored results without participant keys. */
export function shapeOut(s: ShapeRecord): ShapeRecord {
  const r = (s as { results?: unknown }).results;
  if (s.type !== 'activity' || !r || typeof r !== 'object') return s;
  const snap = r as { data?: unknown };
  return { ...s, results: { ...snap, data: withoutParticipantKeys(snap.data) } } as ShapeRecord;
}

/** Results data (the kind's schema, without participant keys) and up to MAX_RESULT_ROWS plain rows for a def and snapshot. */
export function resultsOf(def: unknown, snap: ActivitySnapshot | null | undefined, me?: string): { results: unknown; rows: Array<{ text: string; value?: number }> } {
  if (!snap) return { results: null, rows: [] };
  const rows = (exportRowsOf(def, snap.data) ?? []).slice(0, MAX_RESULT_ROWS).map((r) => (r.value === undefined ? { text: r.text } : { text: r.text, value: r.value }));
  return { results: withoutParticipantKeys(parseResults(def, snap.data), me), rows };
}
