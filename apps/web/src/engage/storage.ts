/**
 * Per-browser engage storage (plan 01, 4.7). `open-board:engage:seen` lists the engage
 * docs this browser keeps in IndexedDB (`engage-<id>`); docs older than 7 days are
 * deleted on load. No app imports: the join page may use this too.
 */
import { BOARD_ID_RE } from "@open-board/schema";

export const SEEN_KEY = "open-board:engage:seen";
export const AUTOSTART_KEY = "open-board:engage:autostart";
export const SEEN_MAX = 20;
export const SEEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const engageDbName = (engageId: string) => "engage-" + engageId;

type Store = Pick<Storage, "getItem" | "setItem">;
interface Seen {
  id: string;
  at: number;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readSeen(storage: Store | null = safeStorage()): Seen[] {
  try {
    const v = JSON.parse(storage?.getItem(SEEN_KEY) ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((e): e is Seen => !!e && typeof e === "object" && typeof e.id === "string" && BOARD_ID_RE.test(e.id) && Number.isFinite(e.at))
      .slice(0, SEEN_MAX);
  } catch {
    return [];
  }
}

function writeSeen(list: Seen[], storage: Store | null) {
  try {
    storage?.setItem(SEEN_KEY, JSON.stringify(list.slice(0, SEEN_MAX)));
  } catch {
    /* private mode */
  }
}

/** Remember (or refresh) an engage doc this browser stores. */
export function noteSeen(engageId: string, now = Date.now(), storage: Store | null = safeStorage()) {
  writeSeen([{ id: engageId, at: now }, ...readSeen(storage).filter((e) => e.id !== engageId)], storage);
}

/**
 * Delete stored engage docs older than 7 days (and ones pushed off the list).
 * Returns the ids deleted. `keep` is never deleted (a session in use).
 */
export function cleanupSeen(
  opts: { now?: number; keep?: string | null; storage?: Store | null; deleteDb?: (name: string) => void } = {},
): string[] {
  const storage = opts.storage === undefined ? safeStorage() : opts.storage;
  const now = opts.now ?? Date.now();
  const del = opts.deleteDb ?? ((name: string) => {
    try {
      if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(name);
    } catch {
      /* ignore */
    }
  });
  let raw: unknown;
  try {
    raw = JSON.parse(storage?.getItem(SEEN_KEY) ?? "[]");
  } catch {
    raw = [];
  }
  const all = readSeen(storage);
  const keep: Seen[] = [];
  const gone: string[] = [];
  for (const e of all) {
    if (e.id !== opts.keep && now - e.at > SEEN_TTL_MS) gone.push(e.id);
    else keep.push(e);
  }
  // Entries past the list cap are forgotten: delete their docs too.
  if (Array.isArray(raw)) {
    for (const e of raw.slice(SEEN_MAX) as Array<{ id?: unknown }>) {
      if (typeof e?.id === "string" && BOARD_ID_RE.test(e.id) && e.id !== opts.keep && !keep.some((k) => k.id === e.id)) gone.push(e.id);
    }
  }
  for (const id of gone) del(engageDbName(id));
  if (gone.length) writeSeen(keep, storage);
  return gone;
}

/** "Start activities when their slide is shown" (default on). */
export function readAutostart(storage: Store | null = safeStorage()): boolean {
  try {
    return storage?.getItem(AUTOSTART_KEY) !== "0";
  } catch {
    return true;
  }
}
export function writeAutostart(on: boolean, storage: Store | null = safeStorage()) {
  try {
    storage?.setItem(AUTOSTART_KEY, on ? "1" : "0");
  } catch {
    /* private mode */
  }
}
