/**
 * Version history for the open board (see @open-board/schema/versions for the format).
 *
 * Saves a version about every 30 minutes while this user edits (after a random 2–30 s
 * delay and a re-check, so peers editing together rarely both save), and when the tab is
 * hidden after edits. Restores are non-destructive: the current state is saved first,
 * the restore is one undo step, and the result is saved as a "restore" version.
 */
import {
  AUTO_VERSION_HIDDEN_MIN_MS, AUTO_VERSION_INTERVAL_MS, VERSIONS_MAP, VersionError, createVersion, listVersions, markEditor,
  pruneVersions, readVersion, renameVersion, restorePlan,
  type ReadVersion, type RenameResult, type RestorePlan, type SaveResult, type VersionContent, type VersionHeader,
} from "@open-board/schema/versions";
import type { AnyRecord } from "@open-board/schema";
import type { Author } from "@open-board/schema/collab";
import type { BoardStore, StoreChange } from "../store/store";

/**
 * What it takes to bring `preview` in line with `live` for the given record ids only
 * (and board meta): a live preview follows edits without re-diffing the whole board.
 */
export function partialPlan(live: BoardStore, preview: BoardStore, ids: Iterable<string>): RestorePlan {
  const cur: AnyRecord[] = [];
  const target: AnyRecord[] = [];
  for (const id of ids) {
    const c = preview.get(id);
    if (c) cur.push(c);
    const t = live.get(id);
    if (t) target.push(t);
  }
  return restorePlan(cur, preview.metaSnapshot(), { meta: live.metaSnapshot(), records: target });
}

export const VERSIONS_ORIGIN = Symbol("open-board-versions");

/** Autosave waits a random delay in this range once due (ms). */
export const AUTO_JITTER_MIN_MS = 2_000;
export const AUTO_JITTER_MAX_MS = 30_000;

export interface VersionHistoryOptions {
  me: () => Author;
  /** Private mode is on: autosave is skipped. */
  privateMode: () => boolean;
  now?: () => number;
  random?: () => number;
}

export type RestoreResult =
  | { ok: true; added: number; updated: number; removed: number; savedBefore: boolean; left: number }
  | { ok: false; reason: "unreadable" | "same"; added: 0; updated: 0; removed: 0; savedBefore: false };

export class VersionHistory {
  private list: VersionHeader[] = [];
  private listeners = new Set<() => void>();
  private off: Array<() => void> = [];
  private loaded = false;
  private destroyed = false;
  /** This user edited since the newest version. */
  private dirty = false;
  /** When this user first edited a board that has no versions yet. */
  private firstEditAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Last autosave that couldn't be kept (board too big, history full): wait a full interval before retrying. */
  private failedAt: number | null = null;
  private restoring = false;
  private markQueued = false;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private readonly store: BoardStore, private readonly opts: VersionHistoryOptions) {
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
    const map = store.doc.getMap(VERSIONS_MAP);
    const onVersions = () => this.refresh();
    map.observe(onVersions);
    this.off.push(() => map.unobserve(onVersions));
    this.off.push(store.subscribe(this.onChange));
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibility);
      this.off.push(() => document.removeEventListener("visibilitychange", this.onVisibility));
    }
    this.list = listVersions(store.doc, { now: this.now() });
    void store.whenLoaded.then(() => {
      if (this.destroyed || store.doc.isDestroyed) return;
      this.loaded = true;
      pruneVersions(store.doc, VERSIONS_ORIGIN, this.now());
      this.refresh();
    });
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  /** Usable versions, newest first (at most MAX_VERSIONS_LISTED). */
  getList = (): VersionHeader[] => this.list;

  /** The board as it is now (hidden private-mode items included). */
  current(): VersionContent {
    return { meta: this.store.metaSnapshot(), records: [...this.store.all()] };
  }

  /** Save the current state as a named version. */
  save(name: string): SaveResult {
    const r = createVersion(this.store.doc, { by: this.opts.me(), kind: "manual", content: this.current(), name, now: this.now() }, VERSIONS_ORIGIN);
    if (r.ok) this.clean();
    return r;
  }

  rename(id: string, name: string): RenameResult {
    return renameVersion(this.store.doc, id, name, VERSIONS_ORIGIN, this.now());
  }

  /** One version's header and content. Throws VersionError. */
  read(id: string): ReadVersion {
    return readVersion(this.store.doc, id, this.now());
  }

  /**
   * Restore a version: save the current state ("before-restore"), apply the
   * change as one undo step, then save the result ("restore").
   */
  restore(id: string): RestoreResult {
    const fail = (reason: "unreadable" | "same") => ({ ok: false, reason, added: 0, updated: 0, removed: 0, savedBefore: false }) as const;
    let target: ReadVersion;
    try {
      target = this.read(id);
    } catch (e) {
      if (e instanceof VersionError) return fail("unreadable");
      throw e;
    }
    const plan = restorePlan(this.store.all(), this.store.metaSnapshot(), target);
    if (!plan.puts.length && !plan.deletes.length && !plan.meta) return fail("same");
    const by = this.opts.me();
    const before = createVersion(this.store.doc, { by, kind: "before-restore", content: this.current(), now: this.now() }, VERSIONS_ORIGIN);
    const savedBefore = before.ok || before.reason === "duplicate";
    let left = 0;
    this.restoring = true;
    try {
      left = this.store.restore(plan);
    } finally {
      this.restoring = false;
    }
    const h = target.header;
    createVersion(
      this.store.doc,
      { by, kind: "restore", content: this.current(), from: { id: h.id, at: h.at, name: h.name }, now: this.now() },
      VERSIONS_ORIGIN,
    );
    this.clean();
    return { ok: true, added: plan.added, updated: plan.updated, removed: plan.removed, savedBefore, left };
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
    this.off.forEach((o) => o());
    this.listeners.clear();
  }

  // ---------------------------------------------------------------------------

  private refresh() {
    if (this.destroyed || this.store.doc.isDestroyed) return;
    const prevNewest = this.list[0];
    this.list = listVersions(this.store.doc, { now: this.now() });
    const newest = this.list[0];
    // Someone saved a version (it includes our edits so far): start over.
    if (newest && (!prevNewest || newest.at > prevNewest.at)) this.clean();
    for (const l of this.listeners) l();
  }

  private clean() {
    this.dirty = false;
    this.failedAt = null;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private onChange = (c: StoreChange) => {
    if (this.destroyed || this.restoring) return;
    if (!c.local && c.origin !== this.store.undoManager) return;
    this.dirty = true;
    this.firstEditAt ??= this.now();
    if (!this.markQueued) {
      this.markQueued = true;
      queueMicrotask(() => {
        this.markQueued = false;
        if (this.destroyed || this.store.doc.isDestroyed || !this.dirty) return;
        try {
          markEditor(this.store.doc, this.opts.me(), VERSIONS_ORIGIN, this.now());
        } catch {
          /* an invalid local author: nothing to note */
        }
      });
    }
    this.schedule();
  };

  /** When an autosave is due: the interval after the newest version (with none, after the first edit). */
  private dueAt(): number {
    const base = Math.max(this.list[0]?.at ?? this.firstEditAt ?? this.now(), this.failedAt ?? -Infinity);
    return base + AUTO_VERSION_INTERVAL_MS;
  }

  private schedule() {
    if (this.timer !== undefined || !this.dirty) return;
    const jitter = AUTO_JITTER_MIN_MS + Math.floor(this.random() * (AUTO_JITTER_MAX_MS - AUTO_JITTER_MIN_MS));
    const wait = Math.max(0, this.dueAt() - this.now()) + jitter;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.dirty || this.destroyed) return;
      // Re-check: a peer may have saved while we waited.
      this.list = listVersions(this.store.doc, { now: this.now() });
      if (this.dueAt() > this.now()) return this.schedule();
      this.autosave();
    }, wait);
  }

  private autosave(): boolean {
    if (!this.loaded || this.destroyed || this.store.doc.isDestroyed || this.opts.privateMode()) return false;
    const r = createVersion(this.store.doc, { by: this.opts.me(), kind: "auto", content: this.current(), now: this.now() }, VERSIONS_ORIGIN);
    if (r.ok || r.reason === "duplicate" || r.reason === "empty") this.clean();
    // Encoding a big board is costly: don't retry on every edit.
    else this.failedAt = this.now();
    return r.ok;
  }

  private onVisibility = () => {
    if (document.visibilityState !== "hidden" || !this.dirty) return;
    const newest = this.list[0];
    if (newest && this.now() - newest.at < AUTO_VERSION_HIDDEN_MIN_MS) return;
    if (this.failedAt !== null && this.now() - this.failedAt < AUTO_VERSION_INTERVAL_MS) return;
    this.autosave();
  };
}
