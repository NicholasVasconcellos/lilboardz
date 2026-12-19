/**
 * Per-browser participant identity for engage sessions (plan 01, 4.7).
 *
 *   open-board:engage:<engageId>:key  participant key (random, KEY regex; not linked to the board user)
 *   open-board:engage:<engageId>:offline  activity ids answered while offline (the "closed while
 *                                     you were offline" warning survives a reload)
 *   open-board:engage:name            last name typed on the join page
 *   open-board:engage:seen            [{ id, at }], last 20: IndexedDB docs of sessions older than
 *                                     7 days are deleted on load (one list with the board's host:
 *                                     `engage/storage.ts`)
 *
 * Local storage holds a random key, a name and activity ids; nothing else. Every read is validated.
 */
import { KEY, cleanText } from "@open-board/schema/text";
import { MAX_PARTICIPANT_NAME } from "@open-board/schema/engage/constants";
import { randomId } from "@open-board/schema/ids";
import { deleteEngageDb, engageDbName, noteSeen, readSeen, SEEN_KEY, SEEN_MAX, SEEN_TTL_MS } from "../engage/storage";

export { engageDbName, noteSeen, readSeen, SEEN_KEY };
export const MAX_SEEN = SEEN_MAX;
export const SEEN_MAX_AGE_MS = SEEN_TTL_MS;

export type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFIX = "open-board:engage:";
export const NAME_KEY = `${PREFIX}name`;

export const participantKeyKey = (engageId: string) => `${PREFIX}${engageId}:key`;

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

export const offlineKey = (engageId: string) => `${PREFIX}${engageId}:offline`;
const MAX_OFFLINE = 20;
const ACTIVITY_ID = /^[A-Za-z0-9:_-]{1,128}$/;

/** Activity ids answered while offline for this session (validated, at most 20). */
export function loadOfflineSent(engageId: string, storage: KeyStorage | null = safeStorage()): Set<string> {
  try {
    const v = JSON.parse(get(storage, offlineKey(engageId)) ?? "[]") as unknown;
    if (!Array.isArray(v)) return new Set();
    return new Set(v.filter((id): id is string => typeof id === "string" && ACTIVITY_ID.test(id)).slice(0, MAX_OFFLINE));
  } catch {
    return new Set();
  }
}
export function saveOfflineSent(engageId: string, ids: Set<string>, storage: KeyStorage | null = safeStorage()) {
  set(storage, offlineKey(engageId), ids.size ? JSON.stringify([...ids].slice(-MAX_OFFLINE)) : null);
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

/** Delete the local copies (IndexedDB doc, participant key) of old sessions. Best effort. */
export function cleanupOld(
  engageId: string,
  opts: { now?: number; storage?: KeyStorage | null; deleteDb?: (name: string) => void } = {},
): string[] {
  const storage = opts.storage === undefined ? safeStorage() : opts.storage;
  const old = noteSeen(engageId, opts.now ?? Date.now(), storage);
  const del = opts.deleteDb ?? deleteEngageDb;
  for (const id of old) {
    del(engageDbName(id));
    set(storage, participantKeyKey(id), null);
    set(storage, offlineKey(id), null);
  }
  return old;
}
