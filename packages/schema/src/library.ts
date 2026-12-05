/**
 * Board library: the user's own list of boards and spaces (folders).
 *
 * Kept per device (web: localStorage; MCP: per user). It is not board data and
 * never syncs to peers. Pure functions: every update returns a new Library.
 * Board names here are a cache of the board doc's meta name, for listing.
 */
import { z } from "zod";
import { randomId } from "./ids";
import { parseBoardIcon } from "./meta";

export const LIBRARY_VERSION = 1;
export const MAX_LIBRARY_BOARDS = 2000;
export const MAX_SPACES = 200;
export const MAX_LIBRARY_NAME = 200;

const BoardKey = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const SpaceId = z.string().regex(/^space:[A-Za-z0-9_-]{6,64}$/);
const time = z.number().int().nonnegative();
const name = z.string().max(MAX_LIBRARY_NAME);

export const LibraryBoard = z.object({
  id: BoardKey,
  name,
  /** Cached board icon id (one of BOARD_ICONS) or "". Older libraries may hold emoji; reads map them to ids. */
  icon: z.string().max(16).default(""),
  starred: z.boolean(),
  spaceId: SpaceId.nullable(),
  createdAt: time,
  openedAt: time,
});
export type LibraryBoard = z.infer<typeof LibraryBoard>;

export const Space = z.object({ id: SpaceId, name, createdAt: time });
export type Space = z.infer<typeof Space>;

export interface Library {
  version: number;
  boards: LibraryBoard[];
  spaces: Space[];
}

export const emptyLibrary = (): Library => ({ version: LIBRARY_VERSION, boards: [], spaces: [] });
export const createSpaceId = () => `space:${randomId()}`;

/** Clean a user-typed name: no control/bidi characters, trimmed, capped. */
export function cleanLibraryName(v: unknown): string {
  if (typeof v !== "string") return "";
  const clean = v.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, "").trim();
  return [...clean].slice(0, MAX_LIBRARY_NAME).join("").trim();
}

/** Parse stored data. Bad entries are dropped, never thrown. */
export function parseLibrary(raw: unknown): Library {
  const out = emptyLibrary();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  const spaceIds = new Set<string>();
  if (Array.isArray(r.spaces)) {
    for (const s of r.spaces.slice(0, MAX_SPACES)) {
      const p = Space.safeParse(s);
      if (p.success && !spaceIds.has(p.data.id)) {
        spaceIds.add(p.data.id);
        out.spaces.push({ ...p.data, name: cleanLibraryName(p.data.name) });
      }
    }
  }
  const seen = new Set<string>();
  if (Array.isArray(r.boards)) {
    for (const b of r.boards.slice(0, MAX_LIBRARY_BOARDS)) {
      const p = LibraryBoard.safeParse(b);
      if (!p.success || seen.has(p.data.id)) continue;
      seen.add(p.data.id);
      const spaceId = p.data.spaceId && spaceIds.has(p.data.spaceId) ? p.data.spaceId : null;
      out.boards.push({ ...p.data, name: cleanLibraryName(p.data.name), icon: parseBoardIcon(p.data.icon), spaceId });
    }
  }
  return out;
}

const mapBoard = (lib: Library, id: string, fn: (b: LibraryBoard) => LibraryBoard): Library => ({
  ...lib,
  boards: lib.boards.map((b) => (b.id === id ? fn(b) : b)),
});

export const findBoard = (lib: Library, id: string) => lib.boards.find((b) => b.id === id);
export const findSpace = (lib: Library, id: string) => lib.spaces.find((s) => s.id === id);

/**
 * Record that a board was opened (adds it if new). `name`/`icon` update the cached values when given.
 * `touch: false` refreshes name/icon without changing the last-opened time.
 */
export function touchBoard(lib: Library, id: string, opts: { name?: string; icon?: string; now?: number; touch?: boolean } = {}): Library {
  if (!BoardKey.safeParse(id).success) return lib;
  const now = opts.now ?? Date.now();
  const existing = findBoard(lib, id);
  if (existing) {
    const next = {
      ...existing,
      openedAt: opts.touch === false ? existing.openedAt : now,
      name: opts.name === undefined ? existing.name : cleanLibraryName(opts.name),
      icon: opts.icon === undefined ? existing.icon : parseBoardIcon(opts.icon),
    };
    if (next.openedAt === existing.openedAt && next.name === existing.name && next.icon === existing.icon) return lib;
    return mapBoard(lib, id, () => next);
  }
  const board: LibraryBoard = { id, name: cleanLibraryName(opts.name ?? ""), icon: parseBoardIcon(opts.icon), starred: false, spaceId: null, createdAt: now, openedAt: now };
  let boards = [board, ...lib.boards];
  // Over the cap: forget the least recently opened, unstarred boards first.
  if (boards.length > MAX_LIBRARY_BOARDS) {
    const drop = [...boards].sort((a, b) => Number(a.starred) - Number(b.starred) || a.openedAt - b.openedAt)[0];
    boards = boards.filter((b) => b !== drop);
  }
  return { ...lib, boards };
}

/** Update the cached name only (no-op for unknown boards). */
export function renameBoard(lib: Library, id: string, name: string): Library {
  if (!findBoard(lib, id)) return lib;
  return mapBoard(lib, id, (b) => ({ ...b, name: cleanLibraryName(name) }));
}

export function starBoard(lib: Library, id: string, starred: boolean): Library {
  if (!findBoard(lib, id)) return lib;
  return mapBoard(lib, id, (b) => ({ ...b, starred }));
}

export function removeBoard(lib: Library, id: string): Library {
  return { ...lib, boards: lib.boards.filter((b) => b.id !== id) };
}

/** Put a board in a space, or take it out with `null`. Unknown space ids are rejected. */
export function moveBoard(lib: Library, id: string, spaceId: string | null): Library {
  if (!findBoard(lib, id)) return lib;
  if (spaceId !== null && !findSpace(lib, spaceId)) return lib;
  return mapBoard(lib, id, (b) => ({ ...b, spaceId }));
}

export function createSpace(lib: Library, spaceName: string, opts: { id?: string; now?: number } = {}): { library: Library; space: Space | null } {
  const n = cleanLibraryName(spaceName);
  if (!n || lib.spaces.length >= MAX_SPACES) return { library: lib, space: null };
  const space: Space = { id: opts.id ?? createSpaceId(), name: n, createdAt: opts.now ?? Date.now() };
  return { library: { ...lib, spaces: [...lib.spaces, space] }, space };
}

export function renameSpace(lib: Library, id: string, spaceName: string): Library {
  const n = cleanLibraryName(spaceName);
  if (!n || !findSpace(lib, id)) return lib;
  return { ...lib, spaces: lib.spaces.map((s) => (s.id === id ? { ...s, name: n } : s)) };
}

/** Delete a space. Its boards are kept and moved out of it. */
export function deleteSpace(lib: Library, id: string): Library {
  return {
    ...lib,
    spaces: lib.spaces.filter((s) => s.id !== id),
    boards: lib.boards.map((b) => (b.spaceId === id ? { ...b, spaceId: null } : b)),
  };
}

export interface BoardQuery {
  /** "recent" (default) = all, newest opened first. */
  view?: "recent" | "starred" | "all";
  spaceId?: string | null;
  /** Case-insensitive substring of the name. */
  text?: string;
  limit?: number;
}

export const displayName = (b: Pick<LibraryBoard, "name">) => b.name || "Untitled board";

/** Filter and sort boards. "all" sorts by name; others by last opened. */
export function queryBoards(lib: Library, q: BoardQuery = {}): LibraryBoard[] {
  const text = q.text?.trim().toLowerCase();
  let out = lib.boards.filter((b) => {
    if (q.view === "starred" && !b.starred) return false;
    if (q.spaceId !== undefined && b.spaceId !== q.spaceId) return false;
    if (text && !displayName(b).toLowerCase().includes(text)) return false;
    return true;
  });
  out =
    q.view === "all"
      ? out.sort((a, b) => displayName(a).localeCompare(displayName(b)) || b.openedAt - a.openedAt)
      : out.sort((a, b) => b.openedAt - a.openedAt);
  return q.limit ? out.slice(0, q.limit) : out;
}
