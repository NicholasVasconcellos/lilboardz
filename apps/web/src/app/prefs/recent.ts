/**
 * Boards opened on this device, newest first, for the boards list.
 * Local only: it's a convenience list, not an account.
 */
import { parseBoardIcon, parseBoardName } from "@open-board/schema";
import { isValidBoardId } from "../../sync/room";

export interface RecentBoard {
  id: string;
  name: string;
  icon: string;
  /** Last opened, ms since epoch. */
  at: number;
}

export const RECENT_KEY = "ob:recent";
export const MAX_RECENT = 30;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

export function parseRecent(raw: string | null): RecentBoard[] {
  if (!raw) return [];
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(v)) return [];
  const out: RecentBoard[] = [];
  const seen = new Set<string>();
  for (const e of v) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    // Only well-formed board ids (same check as the URL hash).
    const id = typeof o.id === "string" && isValidBoardId(o.id) ? o.id : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: parseBoardName(o.name), icon: parseBoardIcon(o.icon), at: Number.isFinite(o.at) ? Number(o.at) : 0 });
    if (out.length >= MAX_RECENT) break;
  }
  return out.sort((a, b) => b.at - a.at);
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class RecentBoards {
  private list: RecentBoard[];
  private listeners = new Set<() => void>();
  constructor(private readonly storage: Storage | null = defaultStorage()) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(RECENT_KEY) ?? null;
    } catch {
      /* blocked */
    }
    this.list = parseRecent(raw);
  }

  get = (): readonly RecentBoard[] => this.list;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  /** Add or refresh a board. `touch` moves it to the top. */
  upsert(b: { id: string; name: string; icon: string }, touch = true, now = Date.now()) {
    const prev = this.list.find((r) => r.id === b.id);
    const entry: RecentBoard = { id: b.id, name: parseBoardName(b.name), icon: parseBoardIcon(b.icon), at: touch || !prev ? now : prev.at };
    if (prev && prev.name === entry.name && prev.icon === entry.icon && prev.at === entry.at) return;
    this.save([entry, ...this.list.filter((r) => r.id !== b.id)]);
  }

  remove(id: string) {
    this.save(this.list.filter((r) => r.id !== id));
  }

  private save(list: RecentBoard[]) {
    this.list = list.sort((a, b) => b.at - a.at).slice(0, MAX_RECENT);
    try {
      this.storage?.setItem(RECENT_KEY, JSON.stringify(this.list));
    } catch {
      /* keep in memory */
    }
    for (const l of this.listeners) l();
  }
}

export const recentBoards = new RecentBoards();
