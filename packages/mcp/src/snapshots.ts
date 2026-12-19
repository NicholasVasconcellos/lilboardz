/**
 * Before-images of the records an MCP change touched, so a change can be reverted even after the
 * server restarted or the board connection was recycled (the in-memory Y.UndoManager is lost then).
 * Kept per user and board, newest last; optionally persisted as JSON lines in a directory.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as Y from 'yjs';
import { META_KEY, RECORDS_KEY } from './schema.js';
import { COMMENTS_MAP, STYLE_DEFAULTS_META_KEY, THEME_META_KEY, parseStyleDefaults } from '@open-board/schema';
import { BOARD_META_ID } from './board/api.js';

const isComment = (id: string) => id.startsWith('thread:') || id.startsWith('comment:');
/** Board meta keys MCP can change (update_board, set_board_theme, set_default_styles). */
const META_FIELDS = ['name', 'icon', THEME_META_KEY, STYLE_DEFAULTS_META_KEY] as const;

export interface Snapshot {
  ts: string;
  records: Record<string, Record<string, unknown> | null>;
  /** Comment map values (plain JSON) by key; null = didn't exist. */
  comments?: Record<string, unknown>;
  /** Board name/icon/theme/default styles before the change (null = wasn't set), when `board:meta` changed. */
  meta?: Record<string, unknown>;
}

const MAX_PER_KEY = 20;

export class SnapshotStore {
  private mem = new Map<string, Snapshot[]>();
  constructor(private readonly dir?: string) { if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 }); }

  /** Capture current values of `ids` in `doc` (null = didn't exist). */
  static capture(doc: Y.Doc, ids: Iterable<string>): Snapshot {
    const records = doc.getMap<Y.Map<unknown>>(RECORDS_KEY);
    const comments = doc.getMap<unknown>(COMMENTS_MAP);
    const out: Snapshot['records'] = {};
    const cm: Record<string, unknown> = {};
    let meta: Record<string, unknown> | undefined;
    for (const id of ids) {
      if (id === BOARD_META_ID) {
        const mm = doc.getMap<unknown>(META_KEY);
        meta = Object.fromEntries(META_FIELDS.map((k) => [k, mm.get(k) ?? null]));
        continue;
      }
      if (isComment(id)) { cm[id] = comments.get(id) ?? null; continue; }
      const m = records.get(id);
      out[id] = m instanceof Y.Map ? (m.toJSON() as Record<string, unknown>) : null;
    }
    return { ts: new Date().toISOString(), records: out, ...(Object.keys(cm).length ? { comments: cm } : {}), ...(meta ? { meta } : {}) };
  }

  /** Put the records back as they were. Records that didn't exist are deleted, with bindings pointing at them. */
  static restore(doc: Y.Doc, snap: Snapshot, origin: unknown) {
    const records = doc.getMap<Y.Map<unknown>>(RECORDS_KEY);
    const comments = doc.getMap<unknown>(COMMENTS_MAP);
    doc.transact(() => {
      if (snap.meta) {
        const mm = doc.getMap<unknown>(META_KEY);
        for (const k of META_FIELDS) {
          if (!(k in snap.meta)) continue;
          const v = snap.meta[k];
          if (v === null || v === undefined) mm.delete(k);
          else if (k === STYLE_DEFAULTS_META_KEY) {
            // An object: restore it validated (snapshot files are local, but stay safe).
            const d = parseStyleDefaults(v);
            if (Object.keys(d).length) mm.set(k, d); else mm.delete(k);
          } else if (typeof v === 'string' && mm.get(k) !== v) mm.set(k, v);
        }
      }
      for (const [id, val] of Object.entries(snap.comments ?? {})) {
        if (!isComment(id)) continue;
        if (val === null) comments.delete(id); else comments.set(id, val);
      }
      const gone = new Set<string>();
      for (const [id, val] of Object.entries(snap.records)) {
        if (id === BOARD_META_ID) continue; // old snapshots stored it as a missing record
        if (val === null) { records.delete(id); gone.add(id); continue; }
        let m = records.get(id);
        if (!(m instanceof Y.Map)) { m = new Y.Map(); records.set(id, m); }
        for (const k of [...m.keys()]) if (!(k in val)) m.delete(k);
        for (const [k, v] of Object.entries(val)) m.set(k, v);
      }
      records.forEach((m, id) => {
        if (id.startsWith('binding:') && m instanceof Y.Map && (gone.has(String(m.get('fromId'))) || gone.has(String(m.get('toId'))))) records.delete(id);
      });
    }, origin);
  }

  push(key: string, snap: Snapshot) {
    const list = this.load(key);
    list.push(snap);
    while (list.length > MAX_PER_KEY) list.shift();
    this.save(key, list);
  }
  pop(key: string): Snapshot | undefined {
    const list = this.load(key);
    const s = list.pop();
    this.save(key, list);
    return s;
  }

  private file(key: string) { return join(this.dir!, createHash('sha256').update(key).digest('hex') + '.json'); }
  private load(key: string): Snapshot[] {
    let list = this.mem.get(key);
    if (!list && this.dir && existsSync(this.file(key))) {
      try { list = JSON.parse(readFileSync(this.file(key), 'utf8')) as Snapshot[]; } catch { list = []; }
    }
    list ??= [];
    this.mem.set(key, list);
    if (this.mem.size > 5000) this.mem.delete(this.mem.keys().next().value!);
    return list;
  }
  private save(key: string, list: Snapshot[]) {
    if (this.dir) writeFileSync(this.file(key), JSON.stringify(list), { mode: 0o600 });
  }
}
