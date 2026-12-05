/**
 * Shape packs for agents: the same bundled packs the web app shows (fetched from the
 * app's /packs/ folder, or read from a local directory), plus packs an agent imports
 * during this server's lifetime. Every SVG is re-cleaned with the shared sanitizer.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as S from '@open-board/schema';
import { BoardError } from './errors.js';

export const DEFAULT_PACKS_SOURCE = 'https://lilboardz.com/packs/';
/** Imported packs kept in memory (per server process). */
const MAX_IMPORTED = 50;

export interface PackSummary {
  id: string; name: string; description?: string; license: string; attribution?: string;
  count: number; source: 'bundled' | 'imported';
}
export interface PackShapeRow { pack: string; id: string; name: string; tags?: string[]; w: number; h: number; recolor?: boolean }

export class PackSource {
  private catalog: Promise<S.PackCatalog> | null = null;
  private packs = new Map<string, Promise<S.ShapePack>>();
  private imported = new Map<string, S.ShapePack>();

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

  async list(): Promise<PackSummary[]> {
    const out: PackSummary[] = [...this.imported.values()].map((p) => summary(p, 'imported'));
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

  async get(id: string): Promise<S.ShapePack> {
    const imp = this.imported.get(id);
    if (imp) return imp;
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

  async search(query: string, packId?: string, limit = 50): Promise<PackShapeRow[]> {
    const ids = packId ? [packId] : (await this.list()).map((p) => p.id);
    const out: PackShapeRow[] = [];
    for (const id of ids) {
      const pack = await this.get(id);
      for (const s of S.searchShapes(pack.shapes, query, limit - out.length)) out.push(row(pack.id, s));
      if (out.length >= limit) break;
    }
    return out;
  }

  async shape(packId: string, shapeId: string): Promise<{ pack: S.ShapePack; shape: S.PackShape }> {
    const pack = await this.get(packId);
    const shape = pack.shapes.find((s) => s.id === shapeId);
    if (!shape) throw new BoardError('not_found', `no shape "${shapeId}" in pack "${packId}"; use search_pack_shapes`);
    return { pack, shape };
  }

  /** Validate a pack manifest (e.g. one an AI wrote) and make it usable for add_pack_shapes. */
  import(manifest: unknown): S.NormalizeResult {
    let r: S.NormalizeResult;
    try {
      r = S.normalizePack(manifest);
    } catch (e) {
      throw new BoardError('invalid_input', e instanceof Error ? e.message : 'invalid pack');
    }
    if (!this.imported.has(r.pack.id) && this.imported.size >= MAX_IMPORTED) {
      this.imported.delete(this.imported.keys().next().value!);
    }
    this.imported.set(r.pack.id, r.pack);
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
