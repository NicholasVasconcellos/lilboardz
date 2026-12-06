/**
 * BoardStore: one Y.Doc per board, laid out as described in @open-board/schema.
 *
 *   doc.getMap(ROOT_MAP): id -> Y.Map of flat record fields (props/meta whole JSON)
 *   doc.getMap(META_MAP): { schemaVersion, name, icon?, theme?, styleDefaults? }
 *
 * Every record read from the doc goes through parseRecord; invalid records are
 * ignored (kept out of the cache). Local writes use LOCAL_ORIGIN so only they
 * land on the undo stack. Sync providers (y-webrtc, awareness) attach to `doc`.
 */
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { sameJson, type RestorePlan, type VersionMeta } from "@open-board/schema/versions";
import {
  MAX_BOARD_NAME, MAX_RECORDS, MAX_TOTAL_POINTS, MAX_TOTAL_SVG_BYTES, META_MAP, ROOT_MAP, SCHEMA_VERSION, STYLE_DEFAULTS_META_KEY, THEME_META_KEY, ThemeId, isShape, parseRecord,
  parseBoardIcon, parseBoardName, parseStyleDefaults, type AnyRecord, type StyleDefaults, type BoardIcon, type BindingRecord, type ShapeRecord,
} from "@open-board/schema";

import { BRIDGE_ORIGIN, writeResults } from "@open-board/schema/engage";
import { StoredSnapshot, type ActivitySnapshot } from "@open-board/schema";

/** Origin of engage bridge writes (activity `results`). Not tracked by the undo manager. */
export { BRIDGE_ORIGIN };

export const LOCAL_ORIGIN = Symbol("open-board-local");
export const INIT_ORIGIN = Symbol("open-board-init");

export interface StoreChange {
  added: Set<string>;
  updated: Set<string>;
  removed: Set<string>;
  /** Previous values of updated/removed records. */
  prev: Map<string, AnyRecord>;
  /** True when the change came from this client's own edits (not undo/redo or remote). */
  local: boolean;
  origin: unknown;
}

export type StoreListener = (change: StoreChange) => void;

/** Shallow patch; `props` and `meta` are merged one level deep. */
export type RecordPatch = { [key: string]: unknown; props?: Record<string, unknown>; meta?: Record<string, unknown> };

export interface StoreOptions {
  /** Persist to IndexedDB (default true when indexedDB exists). */
  persist?: boolean;
  doc?: Y.Doc;
}

export const MAX_NAME = MAX_BOARD_NAME;

/**
 * A multi-write undo step (a drag, a text edit). Writes passed `{ merge: step }`
 * fold into the step's own undo item, never into an earlier unrelated one.
 */
export interface UndoStep {
  readonly base: number;
}

export type MergeOpt = boolean | UndoStep;

export class BoardStore {
  readonly doc: Y.Doc;
  readonly records: Y.Map<Y.Map<unknown>>;
  readonly meta: Y.Map<unknown>;
  readonly undoManager: Y.UndoManager;
  readonly persistence: IndexeddbPersistence | null = null;
  /** Resolves once local persistence has loaded (immediately without it). */
  readonly whenLoaded: Promise<void>;

  private cache = new Map<string, AnyRecord>();
  private listeners = new Set<StoreListener>();
  private metaListeners = new Set<() => void>();
  private pending: StoreChange | null = null;
  private depth = 0;
  private mergeNext = false;
  private rejectListeners = new Set<(count: number) => void>();
  private limitListeners = new Set<(count: number) => void>();
  /** Draw points across all cached records (capped at MAX_TOTAL_POINTS). */
  private points = 0;
  /** Icon SVG text across all cached records (capped at MAX_TOTAL_SVG_BYTES). */
  private svgBytes = 0;
  /** Remote records left out because the board was full; retried when space frees up. */
  private overLimit = new Set<string>();

  constructor(readonly id: string, opts: StoreOptions = {}) {
    this.doc = opts.doc ?? new Y.Doc();
    this.records = this.doc.getMap(ROOT_MAP) as Y.Map<Y.Map<unknown>>;
    this.meta = this.doc.getMap(META_MAP);
    this.undoManager = new Y.UndoManager([this.records, this.meta], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: Number.MAX_SAFE_INTEGER,
    });
    let capped = 0;
    for (const [rid, ymap] of this.records) if (this.readRecord(rid, ymap) === "full") capped++;
    this.reportLimit(capped);
    this.records.observeDeep(this.onDeep);
    this.meta.observe(() => this.metaListeners.forEach((l) => l()));

    const persist = opts.persist ?? typeof indexedDB !== "undefined";
    if (persist) {
      this.persistence = new IndexeddbPersistence(id, this.doc);
      this.whenLoaded = this.persistence.whenSynced.then(() => this.initMeta());
    } else {
      this.initMeta();
      this.whenLoaded = Promise.resolve();
    }
  }

  private initMeta() {
    if (this.meta.get("schemaVersion") === undefined) {
      this.doc.transact(() => this.meta.set("schemaVersion", SCHEMA_VERSION), INIT_ORIGIN);
    }
  }

  // ---------- reads ----------
  get(id: string): AnyRecord | undefined {
    return this.cache.get(id);
  }
  getShape(id: string): ShapeRecord | undefined {
    const r = this.cache.get(id);
    return r && isShape(r) ? r : undefined;
  }
  has(id: string) {
    return this.cache.has(id);
  }
  all(): IterableIterator<AnyRecord> {
    return this.cache.values();
  }
  shapes(): ShapeRecord[] {
    const out: ShapeRecord[] = [];
    for (const r of this.cache.values()) if (isShape(r)) out.push(r);
    return out;
  }
  bindings(): BindingRecord[] {
    const out: BindingRecord[] = [];
    for (const r of this.cache.values()) if (!isShape(r)) out.push(r as BindingRecord);
    return out;
  }
  get size() {
    return this.cache.size;
  }

  // ---------- meta ----------
  getName(): string {
    return parseBoardName(this.meta.get("name"));
  }
  /** Icon id shown before the board title ("" = none). Legacy emoji read as their id. */
  getIcon(): BoardIcon | "" {
    return parseBoardIcon(this.meta.get("icon"));
  }
  setIcon(icon: BoardIcon | "") {
    this.transact(() => {
      if (icon) this.meta.set("icon", icon);
      else this.meta.delete("icon");
    });
  }
  setName(name: string) {
    this.transact(() => this.meta.set("name", name.slice(0, MAX_NAME)));
  }
  /** Board theme id (raw; resolve with getTheme, unknown ids mean the default). */
  getThemeId(): string | undefined {
    const t = this.meta.get(THEME_META_KEY);
    return ThemeId.safeParse(t).success ? (t as string) : undefined;
  }
  /** Theme for a brand-new board: not an undo step. */
  initThemeId(id: string) {
    if (!ThemeId.safeParse(id).success) return;
    this.doc.transact(() => this.meta.set(THEME_META_KEY, id), INIT_ORIGIN);
  }
  setThemeId(id: string) {
    if (!ThemeId.safeParse(id).success) return;
    this.transact(() => this.meta.set(THEME_META_KEY, id));
  }
  /** Board default styles for new objects (validated; bad remote values read as {}). */
  getStyleDefaults(): StyleDefaults {
    return parseStyleDefaults(this.meta.get(STYLE_DEFAULTS_META_KEY));
  }
  /** Replace the board's default styles (an undo step). Empty removes the key. */
  setStyleDefaults(d: StyleDefaults) {
    const v = parseStyleDefaults(d);
    const empty = Object.keys(v).length === 0;
    const cur = this.meta.get(STYLE_DEFAULTS_META_KEY);
    if (empty ? cur === undefined : JSON.stringify(cur) === JSON.stringify(v)) return;
    this.transact(() => {
      if (empty) this.meta.delete(STYLE_DEFAULTS_META_KEY);
      else this.meta.set(STYLE_DEFAULTS_META_KEY, v);
    });
  }
  /** Name, icon and theme, as saved in a version. */
  metaSnapshot(): VersionMeta {
    const meta: VersionMeta = { name: this.getName(), icon: this.getIcon() };
    const theme = this.getThemeId();
    if (theme) meta.theme = theme;
    return meta;
  }
  subscribeMeta(l: () => void) {
    this.metaListeners.add(l);
    return () => this.metaListeners.delete(l);
  }

  // ---------- writes ----------
  /**
   * Run writes as one local transaction and one undo step.
   * `merge: true` folds this into the previous undo step (use during drags).
   */
  transact(fn: () => void, opts: { merge?: MergeOpt } = {}) {
    if (this.depth === 0) {
      this.localPrev.clear();
      if (!this.shouldMerge(opts.merge) && !this.mergeNext) this.undoManager.stopCapturing();
      this.mergeNext = false;
    }
    this.depth++;
    try {
      this.doc.transact(fn, LOCAL_ORIGIN);
    } finally {
      this.depth--;
    }
  }

  private shouldMerge(m: MergeOpt | undefined): boolean {
    if (typeof m === "object") return this.undoManager.undoStack.length > m.base;
    return !!m;
  }

  /** Start a multi-write undo step at the current undo stack position. */
  beginStep(): UndoStep {
    // A pending housekeeping item will absorb the step's first write; count it in.
    const len = this.undoManager.undoStack.length;
    return { base: this.mergeNext ? Math.max(0, len - 1) : len };
  }

  /** Undo whatever the step wrote, leaving no redo entry. No-op if it wrote nothing. */
  rollbackStep(step: UndoStep): boolean {
    let rolled = false;
    while (this.undoManager.undoStack.length > step.base) {
      this.undoManager.undo();
      this.undoManager.redoStack.pop();
      rolled = true;
    }
    return rolled;
  }

  /** Called with the number of records a write rejected as invalid. */
  subscribeRejected(l: (count: number) => void) {
    this.rejectListeners.add(l);
    return () => this.rejectListeners.delete(l);
  }

  private reportRejected(n: number) {
    if (n) for (const l of this.rejectListeners) l(n);
  }

  /** Called with the number of records left out because the board hit MAX_RECORDS, MAX_TOTAL_POINTS or MAX_TOTAL_SVG_BYTES. */
  subscribeLimit(l: (count: number) => void) {
    this.limitListeners.add(l);
    return () => this.limitListeners.delete(l);
  }

  private reportLimit(n: number) {
    if (n) for (const l of this.limitListeners) l(n);
  }

  /** Total draw points on the board. */
  get pointCount() {
    return this.points;
  }

  /** Would replacing `prev` with `rec` stay within the board caps? */
  private fits(rec: AnyRecord, prev: AnyRecord | undefined): boolean {
    if (!prev && this.cache.size >= MAX_RECORDS) return false;
    const grow = pointsOf(rec) - (prev ? pointsOf(prev) : 0);
    if (grow > 0 && this.points + grow > MAX_TOTAL_POINTS) return false;
    const svgGrow = svgBytesOf(rec) - (prev ? svgBytesOf(prev) : 0);
    return svgGrow <= 0 || this.svgBytes + svgGrow <= MAX_TOTAL_SVG_BYTES;
  }

  private setCached(id: string, rec: AnyRecord) {
    const prev = this.cache.get(id);
    if (prev) {
      this.points -= pointsOf(prev);
      this.svgBytes -= svgBytesOf(prev);
    }
    this.points += pointsOf(rec);
    this.svgBytes += svgBytesOf(rec);
    this.cache.set(id, rec);
  }

  private deleteCached(id: string) {
    const prev = this.cache.get(id);
    if (!prev) return;
    this.points -= pointsOf(prev);
    this.svgBytes -= svgBytesOf(prev);
    this.cache.delete(id);
  }

  /**
   * Private mode tag (see @open-board/schema/collab): new shapes get it in
   * meta.private. A re-put of a tagged shape keeps its tag (tools re-put the
   * record they made, which never had it).
   */
  privateTag: { session: string; key: string } | null = null;

  private tagPrivate(rec: AnyRecord, prev: AnyRecord | undefined): AnyRecord {
    if (!rec.id.startsWith("shape:") || !("meta" in rec)) return rec;
    const meta = (rec.meta ?? {}) as Record<string, unknown>;
    if ("private" in meta) return rec;
    const prevTag = prev && "meta" in prev ? (prev.meta as Record<string, unknown> | undefined)?.private : undefined;
    const tag = prev ? prevTag : this.privateTag;
    if (!tag) return rec;
    return { ...rec, meta: { ...meta, private: tag } } as AnyRecord;
  }

  /**
   * Create or replace records. Invalid records are skipped (and reported).
   * `raw` writes records as given: no private-mode tag (version restore).
   */
  put(records: readonly AnyRecord[], opts?: { merge?: MergeOpt; raw?: boolean }): number {
    let rejected = 0;
    let full = 0;
    this.transact(() => {
      for (const rec of records) {
        const valid = parseRecord(rec);
        if (!valid) {
          console.warn("[store] rejected invalid record", rec);
          rejected++;
          continue;
        }
        if (!this.fits(valid, this.cache.get(valid.id))) {
          full++;
          continue;
        }
        this.notePrev(valid.id);
        const existing = this.records.get(valid.id);
        const tagged = opts?.raw ? valid : this.tagPrivate(valid, existing ? this.cache.get(valid.id) : undefined);
        if (existing) this.writeFields(existing, tagged, this.cache.get(valid.id), opts?.raw);
        else {
          const ymap = new Y.Map<unknown>();
          for (const [k, v] of Object.entries(tagged)) ymap.set(k, v);
          this.records.set(valid.id, ymap);
        }
        this.setCached(valid.id, tagged);
      }
    }, opts);
    this.reportRejected(rejected);
    this.reportLimit(full);
    return rejected + full;
  }

  update(id: string, patch: RecordPatch, opts?: { merge?: MergeOpt }) {
    this.updateMany([[id, patch]], opts);
  }

  updateMany(patches: ReadonlyArray<readonly [string, RecordPatch]>, opts?: { merge?: MergeOpt }): number {
    if (!patches.length) return 0;
    let rejected = 0;
    let full = 0;
    this.transact(() => {
      for (const [id, patch] of patches) {
        const cur = this.cache.get(id);
        const ymap = this.records.get(id);
        if (!cur || !ymap) continue;
        const next: Record<string, unknown> = { ...cur, ...patch };
        if (patch.props) next.props = dropUndefined({ ...(cur as { props?: object }).props, ...patch.props });
        if (patch.meta) next.meta = dropUndefined({ ...(cur as { meta?: object }).meta, ...patch.meta });
        next.id = cur.id;
        const valid = parseRecord(next);
        if (!valid) {
          console.warn("[store] rejected invalid update", id, patch);
          rejected++;
          continue;
        }
        if (!this.fits(valid, cur)) {
          full++;
          continue;
        }
        this.notePrev(id);
        this.writeFields(ymap, valid, cur);
        this.setCached(id, valid);
      }
    }, opts);
    this.reportRejected(rejected);
    this.reportLimit(full);
    return rejected + full;
  }

  /**
   * Housekeeping write (e.g. index rebalance). It folds into the next local
   * write's undo step, so it never shows up as an undo step of its own.
   */
  rewrite(patches: ReadonlyArray<readonly [string, RecordPatch]>) {
    const nested = this.depth > 0;
    const before = this.undoManager.undoStack.length;
    this.updateMany(patches, { merge: nested });
    if (!nested && this.undoManager.undoStack.length > before) this.mergeNext = true;
  }

  delete(ids: Iterable<string>, opts?: { merge?: MergeOpt }) {
    this.transact(() => {
      for (const id of ids) {
        if (!this.records.has(id)) continue;
        this.notePrev(id);
        this.records.delete(id);
        this.deleteCached(id);
      }
    }, opts);
  }

  /**
   * Apply a version restore plan as one local transaction (one undo step):
   * deletes, then raw puts, then board meta. Returns the records left out (invalid or over the caps).
   */
  restore(plan: RestorePlan): number {
    let left = 0;
    this.transact(() => {
      this.delete(plan.deletes);
      if (plan.puts.length) left = this.put(plan.puts, { raw: true });
      const m = plan.meta;
      if (m) {
        if (m.name !== this.getName()) this.meta.set("name", m.name.slice(0, MAX_NAME));
        if (m.icon !== this.getIcon()) {
          if (m.icon) this.meta.set("icon", m.icon);
          else this.meta.delete("icon");
        }
        if ((m.theme ?? "") !== (this.getThemeId() ?? "")) {
          if (m.theme && ThemeId.safeParse(m.theme).success) this.meta.set(THEME_META_KEY, m.theme);
          else this.meta.delete(THEME_META_KEY);
        }
      }
    });
    return left;
  }

  /** `anyOrder`: `rec` may order object keys differently from the board (a decoded version), so compare canonically. */
  private writeFields(ymap: Y.Map<unknown>, rec: AnyRecord, prev?: AnyRecord, anyOrder = false) {
    const p = prev as Record<string, unknown> | undefined;
    for (const [k, v] of Object.entries(rec)) {
      if (p && p[k] === v) continue;
      if (p && typeof v === "object" && v !== null && (anyOrder ? sameJson(p[k], v) : JSON.stringify(p[k]) === JSON.stringify(v))) continue;
      ymap.set(k, v);
    }
    for (const k of ymap.keys()) if (!(k in rec)) ymap.delete(k);
  }

  /**
   * Write an activity card's results snapshot (or null) with BRIDGE_ORIGIN: outside
   * undo, its own key on the record map (so it never races `props`). No write when
   * equal. False when the record is not a cached activity or the snapshot is invalid.
   */
  setResults(id: string, snap: ActivitySnapshot | null): boolean {
    const cur = this.cache.get(id);
    if (!cur || !("type" in cur) || cur.type !== "activity") return false;
    if (snap !== null && !StoredSnapshot.safeParse(snap).success) return false;
    return writeResults(this.doc, id, snap, BRIDGE_ORIGIN);
  }

  // ---------- undo ----------
  undo() {
    this.undoManager.undo();
  }
  redo() {
    this.undoManager.redo();
  }
  canUndo() {
    return this.undoManager.undoStack.length > 0;
  }
  canRedo() {
    return this.undoManager.redoStack.length > 0;
  }
  /** Start a new undo step at the next write. */
  stopCapturing() {
    this.undoManager.stopCapturing();
  }

  // ---------- change events ----------
  subscribe(l: StoreListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /**
   * Read a record from the doc into the cache. "full" means it is valid but the
   * board is over its caps: it stays out (an existing record keeps its old value).
   */
  private readRecord(id: string, ymap: unknown): AnyRecord | null | "full" {
    if (!(ymap instanceof Y.Map)) return null;
    // Older MCP writes left out `id`; the map key is the id then.
    const rec = parseRecord({ id, ...ymap.toJSON() });
    if (!rec || rec.id !== id) return null;
    if (!this.fits(rec, this.cache.get(id))) {
      this.overLimit.add(id);
      return "full";
    }
    this.overLimit.delete(id);
    this.setCached(id, rec);
    return rec;
  }

  /** Previous values of records touched by local writes in the current transaction. */
  private localPrev = new Map<string, AnyRecord | null>();
  private notePrev(id: string) {
    if (!this.localPrev.has(id)) this.localPrev.set(id, this.cache.get(id) ?? null);
  }

  /** Ids left out for the caps in the current transaction (for the toast). */
  private capped = new Set<string>();

  private readRemote(id: string, change: StoreChange): boolean {
    const prev = this.cache.get(id);
    const ymap = this.records.get(id);
    if (!ymap) this.overLimit.delete(id);
    const next = ymap ? this.readRecord(id, ymap) : null;
    if (next === "full") {
      this.capped.add(id);
      return false;
    }
    if (!next) {
      if (!prev) return false;
      this.deleteCached(id);
      change.removed.add(id);
      change.prev.set(id, prev);
      return true;
    }
    if (prev) {
      change.updated.add(id);
      change.prev.set(id, prev);
    } else change.added.add(id);
    return false;
  }

  /** Space was freed: give each record that didn't fit one more try. */
  private retrySkipped(change: StoreChange) {
    for (const id of [...this.overLimit]) {
      if (change.removed.has(id)) continue;
      const prev = this.cache.get(id);
      const r = this.readRecord(id, this.records.get(id));
      if (r === "full") continue;
      this.capped.delete(id);
      if (!r) {
        this.overLimit.delete(id);
        continue;
      }
      if (prev) {
        change.updated.add(id);
        if (!change.prev.has(id)) change.prev.set(id, prev);
      } else change.added.add(id);
    }
  }

  private onDeep = (events: Y.YEvent<any>[], tr: Y.Transaction) => {
    const local = tr.origin === LOCAL_ORIGIN;
    const ids = new Set<string>();
    for (const e of events) {
      if (e.target === this.records) for (const key of e.keys.keys()) ids.add(key);
      else if (typeof e.path[0] === "string") ids.add(e.path[0]);
    }
    const change: StoreChange = {
      added: new Set(), updated: new Set(), removed: new Set(), prev: new Map(), local, origin: tr.origin,
    };
    let freed = false;
    for (const id of ids) {
      if (local) {
        // Local writes were validated and cached before reaching the doc.
        const prev = this.localPrev.get(id) ?? null;
        const has = this.cache.has(id);
        if (prev) change.prev.set(id, prev);
        if (!has && prev) {
          change.removed.add(id);
          freed = true;
        } else if (has && prev) change.updated.add(id);
        else if (has) change.added.add(id);
        continue;
      }
      if (this.readRemote(id, change)) freed = true;
    }
    if (local) this.localPrev.clear();
    if (freed && this.overLimit.size) this.retrySkipped(change);
    if (this.capped.size) {
      this.reportLimit(this.capped.size);
      this.capped.clear();
    }
    if (change.added.size || change.updated.size || change.removed.size) {
      for (const l of this.listeners) l(change);
    }
  };

  destroy() {
    this.records.unobserveDeep(this.onDeep);
    this.undoManager.destroy();
    this.persistence?.destroy();
    this.doc.destroy();
    this.listeners.clear();
    this.rejectListeners.clear();
    this.limitListeners.clear();
  }
}

function pointsOf(r: AnyRecord): number {
  return "type" in r && r.type === "draw" ? (r as { props: { points: unknown[] } }).props.points.length : 0;
}

function svgBytesOf(r: AnyRecord): number {
  if (!("type" in r) || r.type !== "icon") return 0;
  const svg = (r as { props: { svg?: unknown } }).props.svg;
  return typeof svg === "string" ? svg.length : 0;
}

/** A patch value of `undefined` removes that key. */
function dropUndefined(o: Record<string, unknown>): Record<string, unknown> {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}
