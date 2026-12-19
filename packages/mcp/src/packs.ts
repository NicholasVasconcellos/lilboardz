/**
 * Shape packs for agents: the same bundled packs the web app shows (fetched from the
 * app's /packs/ folder, or read from a local directory), plus packs an agent imports
 * during this server's lifetime. Every SVG is re-cleaned with the shared sanitizer.
 *
 * Imported packs are private to the user who imported them (keyed by principal userId),
 * can never shadow a bundled pack id, and are capped in count and bytes per user.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as S from '@open-board/schema';
import { BoardError } from './errors.js';

export const DEFAULT_PACKS_SOURCE = 'https://lilboardz.com/packs/';
/** Imported packs kept in memory per user. */
export const MAX_IMPORTED_PER_USER = 20;
/** Total size (JSON bytes) of one user's imported packs. */
export const MAX_IMPORTED_BYTES_PER_USER = 5_000_000;
/** Total size of all users' imported packs in this process; least recently active users go first. */
export const MAX_IMPORTED_BYTES_TOTAL = 200_000_000;

interface UserPacks { packs: Map<string, { pack: S.ShapePack; bytes: number }>; bytes: number }

export interface PackSummary {
  id: string; name: string; description?: string; license: string; attribution?: string;
  count: number; source: 'bundled' | 'imported';
}
export interface PackShapeRow { pack: string; id: string; name: string; tags?: string[]; w: number; h: number; recolor?: boolean }

export class PackSource {
  private catalog: Promise<S.PackCatalog> | null = null;
  private packs = new Map<string, Promise<S.ShapePack>>();
  /** userId -> that user's imported packs. Map order = least recently used first. */
  private imported = new Map<string, UserPacks>();
  private importedBytes = 0;

  /** `source`: an https URL or a local directory holding index.json and the pack files. */
  constructor(readonly source: string = DEFAULT_PACKS_SOURCE) {}

  private async readJson(file: string): Promise<unknown> {
    if (!/^[a-z0-9._-]+\.json$/i.test(file)) throw new BoardError('invalid_input', 'bad pack file name');
    if (/^https:\/\//i.test(this.source)) {
      const url = new URL(file, this.source.endsWith('/') ? this.source : `${this.source}/`);
      const r = await fetch(url, { redirect: 'error' });
      if (!r.ok) throw new BoardError('unavailable', `shape packs unavailable (HTTP ${r.status})`);
      return r.json();
    }
    return JSON.parse(await readFile(join(this.source, file), 'utf8'));
  }

  private loadCatalog(): Promise<S.PackCatalog> {
    if (!this.catalog) {
      this.catalog = this.readJson('index.json').then((c) => {
        const cat = c as S.PackCatalog;
        if (cat?.format !== S.PACK_FORMAT || !Array.isArray(cat.packs)) throw new BoardError('unavailable', 'shape pack catalog has an unknown format');
        return cat;
      });
      this.catalog.catch(() => { this.catalog = null; });
    }
    return this.catalog;
  }

  private userPacks(userId: string): UserPacks | undefined {
    const u = this.imported.get(userId);
    if (u) { this.imported.delete(userId); this.imported.set(userId, u); }
    return u;
  }

  /** Bundled packs plus the packs `userId` imported. */
  async list(userId: string): Promise<PackSummary[]> {
    const out: PackSummary[] = [...(this.userPacks(userId)?.packs.values() ?? [])].map((e) => summary(e.pack, 'imported'));
    try {
      const cat = await this.loadCatalog();
      for (const c of cat.packs) {
        out.push({ id: c.id, name: c.name, description: c.description, license: c.license, attribution: c.attribution, count: c.count, source: 'bundled' });
      }
    } catch (e) {
      if (!out.length) throw e;
    }
    return out;
  }

  /** A bundled pack, or one `userId` imported. Bundled ids always win. */
  async get(id: string, userId: string): Promise<S.ShapePack> {
    let bundled = false;
    try {
      bundled = (await this.loadCatalog()).packs.some((c) => c.id === id);
    } catch (e) {
      const imp = this.userPacks(userId)?.packs.get(id);
      if (imp) return imp.pack;
      throw e;
    }
    if (!bundled) {
      const imp = this.userPacks(userId)?.packs.get(id);
      if (imp) return imp.pack;
      throw new BoardError('not_found', `no shape pack "${id}"; call list_shape_packs`);
    }
    let p = this.packs.get(id);
    if (!p) {
      p = (async () => {
        const entry = (await this.loadCatalog()).packs.find((c) => c.id === id);
        if (!entry) throw new BoardError('not_found', `no shape pack "${id}"; call list_shape_packs`);
        return S.normalizePack(await this.readJson(entry.file)).pack;
      })();
      p.catch(() => this.packs.delete(id));
      this.packs.set(id, p);
    }
    return p;
  }

  async search(userId: string, query: string, packId?: string, limit = 50): Promise<PackShapeRow[]> {
    const ids = packId ? [packId] : (await this.list(userId)).map((p) => p.id);
    const out: PackShapeRow[] = [];
    for (const id of ids) {
      const pack = await this.get(id, userId);
      for (const s of S.searchShapes(pack.shapes, query, limit - out.length)) out.push(row(pack.id, s));
      if (out.length >= limit) break;
    }
    return out;
  }

  async shape(userId: string, packId: string, shapeId: string): Promise<{ pack: S.ShapePack; shape: S.PackShape }> {
    const pack = await this.get(packId, userId);
    const shape = pack.shapes.find((s) => s.id === shapeId);
    if (!shape) throw new BoardError('not_found', `no shape "${shapeId}" in pack "${packId}"; use search_pack_shapes`);
    return { pack, shape };
  }

  /** Validate a pack manifest (e.g. one an AI wrote) and make it usable for `userId`'s add_pack_shapes. */
  async import(userId: string, manifest: unknown): Promise<S.NormalizeResult> {
    let r: S.NormalizeResult;
    try {
      r = S.normalizePack(manifest);
    } catch (e) {
      throw new BoardError('invalid_input', e instanceof Error ? e.message : 'invalid pack');
    }
    const id = r.pack.id;
    let catalog: S.PackCatalog;
    try {
      catalog = await this.loadCatalog();
    } catch {
      throw new BoardError('unavailable', 'shape pack catalog unavailable; cannot check the pack id, retry later');
    }
    if (catalog.packs.some((c) => c.id === id)) {
      throw new BoardError('invalid_input', `pack id "${id}" is a built-in pack; choose another id`);
    }
    const bytes = JSON.stringify(r.pack).length;
    const u: UserPacks = this.userPacks(userId) ?? { packs: new Map(), bytes: 0 };
    const prev = u.packs.get(id);
    const after = u.bytes - (prev?.bytes ?? 0) + bytes;
    if (after > MAX_IMPORTED_BYTES_PER_USER) {
      throw new BoardError('invalid_input', `imported packs are limited to ${Math.round(MAX_IMPORTED_BYTES_PER_USER / 1e6)} MB per user; this would be ${(after / 1e6).toFixed(1)} MB`);
    }
    if (!prev && u.packs.size >= MAX_IMPORTED_PER_USER) {
      throw new BoardError('invalid_input', `imported packs are limited to ${MAX_IMPORTED_PER_USER} per user; re-import an existing id to replace it`);
    }
    u.packs.delete(id);
    u.packs.set(id, { pack: r.pack, bytes });
    u.bytes = after;
    this.importedBytes += bytes - (prev?.bytes ?? 0);
    this.imported.set(userId, u);
    // Process-wide bound: drop the least recently active other users' packs.
    for (const [other, o] of this.imported) {
      if (this.importedBytes <= MAX_IMPORTED_BYTES_TOTAL) break;
      if (other === userId) continue;
      this.imported.delete(other);
      this.importedBytes -= o.bytes;
    }
    return r;
  }
}

function summary(p: S.ShapePack, source: PackSummary['source']): PackSummary {
  return { id: p.id, name: p.name, description: p.description, license: p.license, attribution: p.attribution, count: p.shapes.length, source };
}
export function row(pack: string, s: S.PackShape): PackShapeRow {
  return { pack, id: s.id, name: s.name, ...(s.tags ? { tags: s.tags.slice(0, 6) } : {}), w: s.w, h: s.h, ...(s.recolor ? { recolor: true } : {}) };
}

/** Size a pack shape for the board: small icons scale up to 64px, big notation shapes cap at 400px. */
export function defaultSize(s: S.PackShape): { w: number; h: number } {
  const long = Math.max(s.w, s.h);
  const k = long < 64 ? 64 / long : long > 400 ? 400 / long : 1;
  return { w: Math.max(1, Math.round(s.w * k)), h: Math.max(1, Math.round(s.h * k)) };
}
