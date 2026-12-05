/**
 * Shape pack library for the web app: bundled packs (static JSON under /packs/) plus
 * packs the user imported (kept in this browser's IndexedDB, never uploaded).
 */
import {
  PACK_FORMAT, searchShapes, type PackCatalog, type PackCatalogEntry, type PackShape, type ShapePack,
} from "@open-board/schema";

export interface PackInfo {
  id: string;
  name: string;
  description?: string;
  license: string;
  homepage?: string;
  attribution?: string;
  count: number;
  preview: PackShape[];
  /** true: imported by the user (stored locally). */
  user: boolean;
}

export interface SearchHit { pack: PackInfo; shape: PackShape }

const DB = "lilboardz-packs";
const STORE = "packs";
const base = () => `${import.meta.env.BASE_URL ?? "/"}packs/`;

type Listener = () => void;

export class PackLibrary {
  private catalog: PackCatalogEntry[] = [];
  private user = new Map<string, ShapePack>();
  private full = new Map<string, Promise<ShapePack>>();
  private listeners = new Set<Listener>();
  private ready: Promise<void> | null = null;
  packs: PackInfo[] = [];
  error: string | null = null;

  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }
  private emit() {
    this.packs = [
      ...[...this.user.values()].map((p) => info(p, true)),
      ...this.catalog.map((c) => ({ ...c, user: false })),
    ];
    this.listeners.forEach((l) => l());
  }

  /** Load the catalog and the user's packs (once). */
  load(): Promise<void> {
    this.ready ??= (async () => {
      const [cat, user] = await Promise.allSettled([fetchJson<PackCatalog>(`${base()}index.json`), readUserPacks()]);
      if (cat.status === "fulfilled" && cat.value.format === PACK_FORMAT) this.catalog = cat.value.packs;
      else this.error = "Couldn't load the built-in shape packs.";
      if (user.status === "fulfilled") for (const p of user.value) this.user.set(p.id, p);
      this.emit();
    })();
    return this.ready;
  }

  /** All shapes of a pack (fetched on first use for bundled packs). */
  shapes(id: string): Promise<ShapePack> {
    const u = this.user.get(id);
    if (u) return Promise.resolve(u);
    let p = this.full.get(id);
    if (!p) {
      const entry = this.catalog.find((c) => c.id === id);
      if (!entry) return Promise.reject(new Error("Unknown pack"));
      p = fetchJson<ShapePack>(`${base()}${entry.file}`);
      p.catch(() => this.full.delete(id));
      this.full.set(id, p);
    }
    return p;
  }

  /** Search every pack. Bundled packs load on first search. */
  async search(query: string, limit = 120): Promise<SearchHit[]> {
    await this.load();
    const out: SearchHit[] = [];
    for (const info of this.packs) {
      let pack: ShapePack;
      try { pack = await this.shapes(info.id); } catch { continue; }
      for (const shape of searchShapes(pack.shapes, query, limit - out.length)) out.push({ pack: info, shape });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** Save an imported pack. A pack with the same id is replaced. */
  async addUserPack(pack: ShapePack): Promise<void> {
    if (this.catalog.some((c) => c.id === pack.id)) pack = { ...pack, id: `${pack.id}-custom` };
    this.user.set(pack.id, pack);
    this.emit();
    await writeUserPack(pack).catch(() => undefined);
  }

  async removeUserPack(id: string): Promise<void> {
    this.user.delete(id);
    this.emit();
    await deleteUserPack(id).catch(() => undefined);
  }

  hasUserPack(id: string) {
    return this.user.has(id);
  }
}

function info(p: ShapePack, user: boolean): PackInfo {
  const { shapes, format: _f, version: _v, author: _a, ...meta } = p;
  return { ...meta, count: shapes.length, preview: shapes.slice(0, 12), user };
}

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { credentials: "same-origin" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

// ---------- IndexedDB (user packs) ----------
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no indexedDB"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
const readUserPacks = () => tx<ShapePack[]>("readonly", (s) => s.getAll() as IDBRequest<ShapePack[]>);
const writeUserPack = (p: ShapePack) => tx("readwrite", (s) => s.put(p));
const deleteUserPack = (id: string) => tx("readwrite", (s) => s.delete(id));

/** One library per page. */
export const library = new PackLibrary();
