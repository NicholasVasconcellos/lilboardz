/**
 * BoardStore: one Y.Doc per board, laid out as described in @open-board/schema.
 *
 *   doc.getMap(ROOT_MAP): id -> Y.Map of flat record fields (props/meta whole JSON)
 *   doc.getMap(META_MAP): { schemaVersion, name }
 *
 * Every record read from the doc goes through parseRecord; invalid records are
 * ignored (kept out of the cache). Local writes use LOCAL_ORIGIN so only they
 * land on the undo stack. Sync providers (y-webrtc, awareness) attach to `doc`.
 */
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import {
  META_MAP, ROOT_MAP, SCHEMA_VERSION, isShape, parseRecord,
  type AnyRecord, type BindingRecord, type ShapeRecord,
} from "@open-board/schema";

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

export const MAX_NAME = 200;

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

  constructor(readonly id: string, opts: StoreOptions = {}) {
    this.doc = opts.doc ?? new Y.Doc();
    this.records = this.doc.getMap(ROOT_MAP) as Y.Map<Y.Map<unknown>>;
    this.meta = this.doc.getMap(META_MAP);
    this.undoManager = new Y.UndoManager([this.records, this.meta], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: Number.MAX_SAFE_INTEGER,
    });
    for (const [rid, ymap] of this.records) this.readRecord(rid, ymap);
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
    const n = this.meta.get("name");
    return typeof n === "string" ? n.slice(0, MAX_NAME) : "";
  }
  setName(name: string) {
    this.transact(() => this.meta.set("name", name.slice(0, MAX_NAME)));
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
  transact(fn: () => void, opts: { merge?: boolean } = {}) {
    if (this.depth === 0) {
      this.localPrev.clear();
      if (!opts.merge && !this.mergeNext) this.undoManager.stopCapturing();
      this.mergeNext = false;
    }
    this.depth++;
    try {
      this.doc.transact(fn, LOCAL_ORIGIN);
    } finally {
      this.depth--;
    }
  }

  /** Create or replace records. Invalid records are skipped (and reported). */
  put(records: readonly AnyRecord[], opts?: { merge?: boolean }) {
    this.transact(() => {
      for (const rec of records) {
        const valid = parseRecord(rec);
        if (!valid) {
          console.warn("[store] rejected invalid record", rec);
          continue;
        }
        this.notePrev(valid.id);
        const existing = this.records.get(valid.id);
        if (existing) this.writeFields(existing, valid, this.cache.get(valid.id));
        else {
          const ymap = new Y.Map<unknown>();
          for (const [k, v] of Object.entries(valid)) ymap.set(k, v);
          this.records.set(valid.id, ymap);
        }
        this.cache.set(valid.id, valid);
      }
    }, opts);
  }

  update(id: string, patch: RecordPatch, opts?: { merge?: boolean }) {
    this.updateMany([[id, patch]], opts);
  }

  updateMany(patches: ReadonlyArray<readonly [string, RecordPatch]>, opts?: { merge?: boolean }) {
    if (!patches.length) return;
    this.transact(() => {
      for (const [id, patch] of patches) {
        const cur = this.cache.get(id);
        const ymap = this.records.get(id);
        if (!cur || !ymap) continue;
        const next: Record<string, unknown> = { ...cur, ...patch };
        if (patch.props) next.props = { ...(cur as { props?: object }).props, ...patch.props };
        if (patch.meta) next.meta = { ...(cur as { meta?: object }).meta, ...patch.meta };
        next.id = cur.id;
        const valid = parseRecord(next);
        if (!valid) {
          console.warn("[store] rejected invalid update", id, patch);
          continue;
        }
        this.notePrev(id);
        this.writeFields(ymap, valid, cur);
        this.cache.set(id, valid);
      }
    }, opts);
  }

  delete(ids: Iterable<string>, opts?: { merge?: boolean }) {
    this.transact(() => {
      for (const id of ids) {
        if (!this.records.has(id)) continue;
        this.notePrev(id);
        this.records.delete(id);
        this.cache.delete(id);
      }
    }, opts);
  }

  private writeFields(ymap: Y.Map<unknown>, rec: AnyRecord, prev?: AnyRecord) {
    const p = prev as Record<string, unknown> | undefined;
    for (const [k, v] of Object.entries(rec)) {
      if (p && p[k] === v) continue;
      if (p && typeof v === "object" && v !== null && JSON.stringify(p[k]) === JSON.stringify(v)) continue;
      ymap.set(k, v);
    }
    for (const k of ymap.keys()) if (!(k in rec)) ymap.delete(k);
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

  private readRecord(id: string, ymap: unknown): AnyRecord | null {
    if (!(ymap instanceof Y.Map)) return null;
    const rec = parseRecord(ymap.toJSON());
    if (rec && rec.id === id) {
      this.cache.set(id, rec);
      return rec;
    }
    return null;
  }

  /** Previous values of records touched by local writes in the current transaction. */
  private localPrev = new Map<string, AnyRecord | null>();
  private notePrev(id: string) {
    if (!this.localPrev.has(id)) this.localPrev.set(id, this.cache.get(id) ?? null);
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
    for (const id of ids) {
      if (local) {
        // Local writes were validated and cached before reaching the doc.
        const prev = this.localPrev.get(id) ?? null;
        const has = this.cache.has(id);
        if (prev) change.prev.set(id, prev);
        if (!has && prev) change.removed.add(id);
        else if (has && prev) change.updated.add(id);
        else if (has) change.added.add(id);
        continue;
      }
      const prev = this.cache.get(id);
      const ymap = this.records.get(id);
      const next = ymap ? this.readRecord(id, ymap) : null;
      if (!next) {
        if (prev) {
          this.cache.delete(id);
          change.removed.add(id);
          change.prev.set(id, prev);
        }
      } else if (prev) {
        change.updated.add(id);
        change.prev.set(id, prev);
      } else change.added.add(id);
    }
    if (local) this.localPrev.clear();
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
  }
}
