/**
 * BoardApi: the one surface both the direct MCP tools and code-mode scripts use.
 * Synchronous on purpose: a whole script runs against a staged copy of the doc and
 * commits as one change, or not at all.
 */
import { BoardStore, bounds, type AnchorInput, type ConnectEnds, type BoardInfo, type ShapeInput, type ShapePatch, type Bounds } from './store.js';
import { BoardError } from '../errors.js';
import { SHAPE_TYPES, WORLD_LIMIT, createShapeId, shapeKinds, type ShapeKind, type ShapeRecord, type ShapeType } from '../schema.js';
import type { CommentAuthor } from '@open-board/schema';
import {
  DEFAULT_THEME_ID, anchorDirection, applyStyleDefaults, beginSegmentDrag, cardinal, elbowLayout, getTheme, lanesFromPage, lanesToPage, manualRouteFits, mapLanes,
  MAX_ROUTE_LANES, mergeStyleDefaults, patchStyleDefaults, resolveStyleDefaults, routeFromLanes, themeStyleDefaults, THEMES, themePatch,
  type BoardTheme, type ManualRoute, type ResolvedStyleDefaults, type StyleDefaults, type ThemeDefaults, type Typography,
} from '@open-board/schema';
import * as Shapes from '@open-board/shapes';
import { resetAspectBox } from '@open-board/shapes';
import { z } from 'zod';

export interface ThemeInfo {
  id: string; name: string; description: string; mode: string; current: boolean; defaults: ThemeDefaults;
  /** Font stacks per slot, and font/weight/tracking/line height per kind of text (sticky, geo, text, label). */
  fonts: BoardTheme['fonts']; typography: Typography;
}

/** Public theme summary (no render tokens). */
export const themeInfo = (t: BoardTheme) => ({ id: t.id, name: t.name, description: t.description, mode: t.mode, defaults: t.defaults, fonts: t.fonts, typography: t.typography });

/** Fill props the caller left out with the board's default styles for that type. */
function withDefaults(i: ShapeInput, d: StyleDefaults): ShapeInput {
  return { ...i, props: applyStyleDefaults(i.type, (i.props ?? {}) as Record<string, unknown>, d) };
}
import { stripImageMetadata } from './imageMeta.js';
import { CommentsStore, agentAuthor, viewThread, type CommentQuery, type ThreadView } from './comments.js';
import { cleanText, MAX_ACTIVITY_TITLE } from '@open-board/schema';
import { CollabDoc } from '@open-board/schema/collab';
import { boardMedia, mediaBytes, putBoardMedia, refFor, PinDef, PinInput } from '@open-board/schema/engage';
import { EXPORT_OFFSET, MAX_EXPORT_STICKIES, cardState, exportRowsOf, getKind, parseDef, parseResults, planExport, readSnapshot, type ActivitySnapshot, type CardState } from '@open-board/schema/engage';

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

export type NextDir = 'top' | 'right' | 'bottom' | 'left';
const NEXT_STEP: Record<string, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
/** Same gap the app's quick-create uses. */
const NEXT_GAP = 80;
const overlaps = (a: Bounds, b: Bounds) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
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
  private versionReads = 0;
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
    if (++this.versionReads > MAX_VERSION_READS_PER_CALL) {
      throw new BoardError('limit_exceeded', `at most ${MAX_VERSION_READS_PER_CALL} versions can be opened per call or script`);
    }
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

  create(input: ShapeInput | ShapeInput[]): string[] {
    const list = Array.isArray(input) ? input : [input];
    this.spend(list.length);
    const d = this.newShapeDefaults();
    return list.map((i) => {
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
    return this.create({ type: 'activity', x, y, parentId: o.parentId, props })[0]!;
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
      if (typeof ref === 'string') throw new BoardError('invalid_input', `${ref}; or pass imageFromShapeIds`);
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
    this.spend(1);
    let next: StyleDefaults;
    try {
      next = patchStyleDefaults(this.store.styleDefaults(), styles ?? null);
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

  /**
   * Which coordinate an elbow's bend shifts (the app's elbowLayout), so a flip
   * negates the bend only when mirroring across it. Bound ends leave along
   * their side; legacy ends approximate the side facing the other end.
   */
  private elbowAxis(arrow: ShapeRecord, a0: Pt, b0: Pt, bend: number): 'x' | 'y' {
    const g = this.elbowEnds(arrow, a0, b0);
    return elbowLayout(g.a, g.b, bend, g.da, g.db, g.boxes).axis;
  }

  /**
   * An arrow's ends as the app routes them: bound ends at their anchor (box
   * point), with the side's outward direction and the shape's box.
   */
  private elbowEnds(arrow: ShapeRecord, a0: Pt, b0: Pt) {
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
    return { a, b, da, db, boxes: { a: da && ea?.box, b: db && eb?.box } };
  }

  /** Page points an elbow connector is drawn through (its hand-edited route, else the automatic one). */
  connectorRoute(arrowId: string): Pt[] {
    const s = this.get(String(arrowId));
    if (s.type !== 'arrow') throw new BoardError('invalid_input', `${s.id} is not an arrow`);
    const p = s.props as { kind?: string; bend?: number; route?: ManualRoute };
    const [a0, b0] = arrowEnds(s);
    const g = this.elbowEnds(s, a0, b0);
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

  /** Bound arrow between two shapes. `ends` picks where each end touches (side, 'auto' or {x,y}); default: facing side midpoints. */
  connect(fromId: string, toId: string, props: Record<string, unknown> = {}, ends: ConnectEnds = {}): string {
    this.spend(1);
    const a = this.store.connect(fromId, toId, applyStyleDefaults('arrow', props ?? {}, this.newShapeDefaults()), ends ?? {});
    this.changed.add(a.id);
    return a.id;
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
    const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const;
    const arrow = this.connect(src.id, id!, opts.arrow ?? {}, { from: dir, to: opposite[dir] });
    return { id: id!, arrow };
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
    const list = this.uniqueIds(ids, 1).map((id) => this.get(id)).filter((s) => !s.isLocked && s.type !== 'frame');
    if (!list.length) throw new BoardError('invalid_input', 'nothing to turn: frames and locked shapes don\'t rotate or flip');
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
  if (s.rotation && s.type !== 'arrow' && s.type !== 'frame') o.rotation = Math.round((normRad(s.rotation) / DEG) * 100) / 100;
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
  const title = s.type === 'activity' ? (p.def as Record<string, unknown> | undefined)?.title : undefined;
  return [p.text, p.name, p.emoji, p.alt, title].filter((v) => typeof v === 'string').join(' ');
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
