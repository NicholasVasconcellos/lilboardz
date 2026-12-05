/**
 * Presence over y-protocols awareness: who is here, where their cursor is,
 * what they have selected and what part of the board they see.
 *
 * Awareness state (JSON, one per client):
 *   { user: { name, color, isAgent? }, cursor: {x,y} | null, selection: string[], viewport: {x,y,w,h} | null,
 *     following: clientId | null, hosting?: true }
 * Cursor and viewport are in page coordinates. Remote states are untrusted:
 * always read them through `readPeer`.
 */
import type { Awareness } from "y-protocols/awareness";

export interface PeerUser {
  name: string;
  color: string;
  isAgent?: boolean;
}

export interface PresenceState {
  user: PeerUser;
  cursor: { x: number; y: number } | null;
  selection: string[];
  viewport: { x: number; y: number; w: number; h: number } | null;
  /** Client id of the peer this one follows. */
  following: number | null;
  /** This client runs an engage session's bridge (host tab). Absent = false. */
  hosting?: boolean;
}

export interface Peer extends PresenceState {
  clientId: number;
}

export const MAX_USER_NAME = 32;
export const MAX_SELECTION = 1000;
/** Peers read from awareness (and drawn) at most. */
export const MAX_PEERS = 50;
const COORD = 1e7;

/** Friendly, readable cursor colors (white label text on each). */
export const PRESENCE_COLORS = [
  "#e03131", "#c2255c", "#9c36b5", "#6741d9", "#3b5bdb", "#1971c2",
  "#0c8599", "#099268", "#2f9e44", "#e8590c", "#d9480f", "#5c940d",
] as const;

const ADJECTIVES = [
  "Brave", "Calm", "Clever", "Curious", "Eager", "Gentle", "Happy", "Jolly", "Kind", "Lively",
  "Lucky", "Merry", "Mighty", "Nimble", "Quick", "Quiet", "Sunny", "Swift", "Witty", "Zesty",
];
const ANIMALS = [
  "Badger", "Beaver", "Dolphin", "Falcon", "Fox", "Gecko", "Heron", "Koala", "Lynx", "Moose",
  "Otter", "Owl", "Panda", "Puffin", "Rabbit", "Raven", "Seal", "Tiger", "Turtle", "Wombat",
];

const pick = <T>(list: readonly T[]): T => {
  const b = new Uint32Array(1);
  crypto.getRandomValues(b);
  return list[b[0]! % list.length]!;
};

export function randomUser(): PeerUser {
  return { name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}`, color: pick(PRESENCE_COLORS) };
}

const HEX = /^#[0-9a-f]{6}$/i;

export function cleanName(v: unknown): string {
  if (typeof v !== "string") return "";
  // No control or bidi-override characters in names drawn on the canvas.
  const clean = v.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, "").trim();
  // Cut by code points so an emoji or other astral character isn't split in half.
  return [...clean].slice(0, MAX_USER_NAME).join("").trim();
}

const USER_KEY = "open-board:user";
const KEY_KEY = "open-board:user-key";
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Stable per-browser key for session features (votes, "who presents", private mode).
 * Not secret and not an identity proof: only "is this mine".
 */
export function loadUserKey(storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()): string {
  try {
    const k = storage?.getItem(KEY_KEY);
    if (k && KEY_RE.test(k)) return k;
  } catch {
    /* fall through */
  }
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  const k = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  try {
    storage?.setItem(KEY_KEY, k);
  } catch {
    /* private mode */
  }
  return k;
}

/** The local user, from localStorage, or a new random one (saved). */
export function loadUser(storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()): PeerUser {
  try {
    const raw = storage?.getItem(USER_KEY);
    if (raw) {
      const u = JSON.parse(raw) as Record<string, unknown>;
      const name = cleanName(u.name);
      if (name && typeof u.color === "string" && HEX.test(u.color)) return { name, color: u.color };
    }
  } catch {
    /* fall through */
  }
  const u = randomUser();
  saveUser(u, storage);
  return u;
}

export function saveUser(u: PeerUser, storage: Pick<Storage, "setItem"> | null = safeStorage()) {
  try {
    storage?.setItem(USER_KEY, JSON.stringify({ name: u.name, color: u.color }));
  } catch {
    /* private mode */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= COORD;

/** Validate one remote awareness state. Returns null for anything malformed. */
export function readPeer(clientId: number, state: unknown): Peer | null {
  if (!state || typeof state !== "object") return null;
  const s = state as Record<string, unknown>;
  const u = s.user as Record<string, unknown> | undefined;
  if (!u || typeof u !== "object") return null;
  const name = cleanName(u.name);
  const color = typeof u.color === "string" && HEX.test(u.color) ? u.color : null;
  if (!name || !color) return null;
  const c = s.cursor as Record<string, unknown> | null | undefined;
  const cursor = c && typeof c === "object" && num(c.x) && num(c.y) ? { x: c.x, y: c.y } : null;
  const v = s.viewport as Record<string, unknown> | null | undefined;
  const viewport =
    v && typeof v === "object" && num(v.x) && num(v.y) && num(v.w) && num(v.h) && v.w > 0 && v.h > 0
      ? { x: v.x, y: v.y, w: v.w, h: v.h }
      : null;
  const selection = Array.isArray(s.selection)
    ? s.selection.slice(0, MAX_SELECTION).filter((id): id is string => typeof id === "string" && /^shape:[A-Za-z0-9_-]{6,250}$/.test(id))
    : [];
  const following = typeof s.following === "number" && Number.isSafeInteger(s.following) ? s.following : null;
  const peer: Peer = { clientId, user: { name, color, isAgent: u.isAgent === true }, cursor, selection, viewport, following };
  if (s.hosting === true) peer.hosting = true;
  return peer;
}

/** Valid remote peers, sorted by client id (stable avatar order), at most MAX_PEERS. */
export function readPeers(awareness: Awareness): Peer[] {
  const states = awareness.getStates();
  const ids = [...states.keys()].filter((id) => id !== awareness.clientID).sort((a, b) => a - b);
  const out: Peer[] = [];
  for (const id of ids) {
    const p = readPeer(id, states.get(id));
    if (p) out.push(p);
    if (out.length >= MAX_PEERS) break;
  }
  return out;
}

export function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  const first = [...(parts[0] ?? "?")][0] ?? "?";
  const second = parts.length > 1 ? [...parts[parts.length - 1]!][0] ?? "" : "";
  return (first + second).toUpperCase();
}
