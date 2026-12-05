/**
 * Before-images of the records an MCP change touched, so a change can be reverted even after the
 * server restarted or the board connection was recycled (the in-memory Y.UndoManager is lost then).
 * Kept per user and board, newest last; optionally persisted as JSON lines in a directory.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as Y from 'yjs';
import { RECORDS_KEY } from './schema.js';
import { COMMENTS_MAP } from '@open-board/schema';

const isComment = (id: string) => id.startsWith('thread:') || id.startsWith('comment:');

export interface Snapshot {
  ts: string;
  records: Record<string, Record<string, unknown> | null>;
  /** Comment map values (plain JSON) by key; null = didn't exist. */
  comments?: Record<string, unknown>;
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
    for (const id of ids) {
      if (isComment(id)) { cm[id] = comments.get(id) ?? null; continue; }
      const m = records.get(id);
      out[id] = m instanceof Y.Map ? (m.toJSON() as Record<string, unknown>) : null;
    }
    return { ts: new Date().toISOString(), records: out, ...(Object.keys(cm).length ? { comments: cm } : {}) };
  }

  /** Put the records back as they were. Records that didn't exist are deleted, with bindings pointing at them. */
  static restore(doc: Y.Doc, snap: Snapshot, origin: unknown) {
    const records = doc.getMap<Y.Map<unknown>>(RECORDS_KEY);
    const comments = doc.getMap<unknown>(COMMENTS_MAP);
    doc.transact(() => {
      for (const [id, val] of Object.entries(snap.comments ?? {})) {
        if (!isComment(id)) continue;
        if (val === null) comments.delete(id); else comments.set(id, val);
      }
      const gone = new Set<string>();
      for (const [id, val] of Object.entries(snap.records)) {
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
