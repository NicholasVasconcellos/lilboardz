/**
 * Per-browser participant identity for engage sessions (plan 01, 4.7).
 *
 *   open-board:engage:<engageId>:key  participant key (random, KEY regex; not linked to the board user)
 *   open-board:engage:name            last name typed on the join page
 *   open-board:engage:seen            [{ id, at }], last 20: IndexedDB docs of sessions older than
 *                                     7 days are deleted on load
 *
 * Local storage holds a random key and a name; nothing else. Every read is validated.
 */
import { KEY, MAX_PARTICIPANT_NAME, cleanText, randomId } from "@open-board/schema";
import { isValidBoardId } from "../sync/room";

export type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFIX = "open-board:engage:";
export const NAME_KEY = `${PREFIX}name`;
export const SEEN_KEY = `${PREFIX}seen`;
export const MAX_SEEN = 20;
export const SEEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const participantKeyKey = (engageId: string) => `${PREFIX}${engageId}:key`;
/** IndexedDB name of an engage doc. */
export const engageDbName = (engageId: string) => `engage-${engageId}`;

export function safeStorage(): KeyStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function get(storage: KeyStorage | null, k: string): string | null {
  try {
    return storage?.getItem(k) ?? null;
  } catch {
    return null;
  }
}
function set(storage: KeyStorage | null, k: string, v: string | null) {
  try {
    if (v === null) storage?.removeItem(k);
    else storage?.setItem(k, v);
  } catch {
    /* private mode or full: keep going in memory */
  }
}

/** The participant key for this engage id: created once, replaced when tampered with. */
export function participantKey(engageId: string, storage: KeyStorage | null = safeStorage()): string {
  const k = get(storage, participantKeyKey(engageId));
  if (k && KEY.test(k) && k !== "mod") return k;
  const next = randomId(16);
  set(storage, participantKeyKey(engageId), next);
  return next;
}

export const cleanName = (v: unknown): string => cleanText(v, MAX_PARTICIPANT_NAME);

/** Last name typed, cleaned; null when none. */
export function loadName(storage: KeyStorage | null = safeStorage()): string | null {
  return cleanName(get(storage, NAME_KEY)) || null;
}
export function saveName(name: string | null, storage: KeyStorage | null = safeStorage()) {
  const n = name === null ? "" : cleanName(name);
  set(storage, NAME_KEY, n || null);
}

export interface SeenEntry {
  id: string;
  at: number;
}

export function readSeen(storage: KeyStorage | null = safeStorage()): SeenEntry[] {
  try {
    const raw = JSON.parse(get(storage, SEEN_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    const out: SeenEntry[] = [];
    for (const e of raw.slice(0, MAX_SEEN * 2)) {
      if (!e || typeof e !== "object") continue;
      const { id, at } = e as Record<string, unknown>;
      if (isValidBoardId(id) && typeof at === "number" && Number.isFinite(at) && !out.some((o) => o.id === id)) {
        out.push({ id, at });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Record a visit to `engageId` and return the ids whose local data should be deleted:
 * sessions not seen for 7 days, and sessions pushed off the end of the list (last 20 kept).
 */
export function noteSeen(engageId: string, now = Date.now(), storage: KeyStorage | null = safeStorage()): string[] {
  const all = [{ id: engageId, at: now }, ...readSeen(storage).filter((e) => e.id !== engageId)];
  const fresh = all.filter((e) => e.id === engageId || now - e.at <= SEEN_MAX_AGE_MS);
  const keep = fresh.slice(0, MAX_SEEN);
  set(storage, SEEN_KEY, JSON.stringify(keep));
  return all.filter((e) => !keep.includes(e)).map((e) => e.id);
}

/** Delete the local copies (IndexedDB doc, participant key) of old sessions. Best effort. */
export function cleanupOld(
  engageId: string,
  opts: { now?: number; storage?: KeyStorage | null; deleteDb?: (name: string) => void } = {},
): string[] {
  const storage = opts.storage === undefined ? safeStorage() : opts.storage;
  const old = noteSeen(engageId, opts.now ?? Date.now(), storage);
  const del =
    opts.deleteDb ??
    ((name: string) => {
      try {
        if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(name);
      } catch {
        /* ignore */
      }
    });
  for (const id of old) {
    del(engageDbName(id));
    set(storage, participantKeyKey(id), null);
  }
  return old;
}
