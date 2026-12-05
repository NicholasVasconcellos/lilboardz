/**
 * A small local index of comment threads on other boards opened in this browser,
 * for the Updates sidebar's "Everywhere else" tab. Kept in localStorage (this
 * device only; board data itself stays in each board's IndexedDB copy).
 * Everything read back is re-validated: treat it like any other untrusted input.
 */
import { isValidBoardId } from "@open-board/schema";
import type { ThreadView } from "./store";

const KEY = "open-board:comment-index";
const OPEN_KEY = "open-board:open-thread";
const MAX_BOARDS = 30;
const MAX_THREADS = 20;
const MAX_SNIPPET = 200;

export interface IndexedThread {
  id: string;
  author: { name: string; color: string };
  text: string;
  createdAt: number;
  resolved: boolean;
  replies: number;
}
export interface IndexedBoard {
  boardId: string;
  name: string;
  updatedAt: number;
  threads: IndexedThread[];
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const local = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function readThread(v: unknown): IndexedThread | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  const a = (t.author ?? {}) as Record<string, unknown>;
  const id = str(t.id, 80);
  if (!/^thread:[A-Za-z0-9_-]{6,64}$/.test(id)) return null;
  const color = str(a.color, 7);
  return {
    id,
    author: { name: str(a.name, 64) || "Someone", color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#6b6e75" },
    text: str(t.text, MAX_SNIPPET),
    createdAt: num(t.createdAt),
    resolved: t.resolved === true,
    replies: Math.max(0, Math.min(10_000, Math.floor(num(t.replies)))),
  };
}

export function readIndex(storage: Storage | null = local()): IndexedBoard[] {
  let raw: unknown;
  try {
    raw = JSON.parse(storage?.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: IndexedBoard[] = [];
  for (const b of raw.slice(0, MAX_BOARDS)) {
    if (!b || typeof b !== "object") continue;
    const r = b as Record<string, unknown>;
    const boardId = str(r.boardId, 200);
    if (!isValidBoardId(boardId)) continue;
    const threads = Array.isArray(r.threads) ? r.threads.slice(0, MAX_THREADS).map(readThread).filter((t): t is IndexedThread => !!t) : [];
    out.push({ boardId, name: str(r.name, 200), updatedAt: num(r.updatedAt), threads });
  }
  return out;
}

/** Record this board's threads (newest first, capped). A board with no threads is dropped. */
export function saveBoard(boardId: string, name: string, threads: readonly ThreadView[], storage: Storage | null = local()) {
  if (!storage || !isValidBoardId(boardId)) return;
  const rest = readIndex(storage).filter((b) => b.boardId !== boardId);
  const list: IndexedBoard[] = threads.length
    ? [
        {
          boardId,
          name: name.slice(0, 200),
          updatedAt: Math.max(...threads.map((t) => t.comments[t.comments.length - 1]!.createdAt)),
          threads: threads
            .slice(-MAX_THREADS)
            .reverse()
            .map((t) => ({
              id: t.id,
              author: { name: t.comments[0]!.author.name, color: t.comments[0]!.author.color },
              text: (t.comments[0]!.text || "Picture").slice(0, MAX_SNIPPET),
              createdAt: t.createdAt,
              resolved: t.resolved,
              replies: t.comments.length - 1,
            })),
        },
        ...rest,
      ]
    : rest;
  try {
    storage.setItem(KEY, JSON.stringify(list.slice(0, MAX_BOARDS)));
  } catch {
    /* full or private mode */
  }
}

/** Ask the next board load to open a thread (used when jumping to another board). */
export function requestOpenThread(threadId: string) {
  try {
    sessionStorage.setItem(OPEN_KEY, threadId);
  } catch {
    /* private mode */
  }
}
export function takeOpenThread(): string | null {
  try {
    const v = sessionStorage.getItem(OPEN_KEY);
    sessionStorage.removeItem(OPEN_KEY);
    return v;
  } catch {
    return null;
  }
}
