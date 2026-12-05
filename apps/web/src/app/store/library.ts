/**
 * This browser's board library (boards list, stars, spaces), kept in localStorage.
 * Model and rules live in @open-board/schema (shared with the MCP server).
 * Other tabs see changes through the `storage` event.
 */
import { parseLibrary, emptyLibrary, type Library } from "@open-board/schema";
import { BoardStore } from "./store";

export const LIBRARY_KEY = "open-board:library";

type Storage_ = Pick<Storage, "getItem" | "setItem">;

function safeStorage(): Storage_ | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class LocalLibrary {
  private lib: Library;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: Storage_ | null = safeStorage()) {
    this.lib = this.load();
    if (typeof window !== "undefined") window.addEventListener("storage", this.onStorage);
  }

  private load(): Library {
    try {
      const raw = this.storage?.getItem(LIBRARY_KEY);
      return raw ? parseLibrary(JSON.parse(raw)) : emptyLibrary();
    } catch {
      return emptyLibrary();
    }
  }

  private onStorage = (e: StorageEvent) => {
    if (e.key !== LIBRARY_KEY) return;
    this.lib = this.load();
    this.listeners.forEach((l) => l());
  };

  get = () => this.lib;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  update(fn: (lib: Library) => Library) {
    // Re-read first so a write from another tab isn't lost.
    const next = fn(this.load());
    this.lib = next;
    try {
      this.storage?.setItem(LIBRARY_KEY, JSON.stringify(next));
    } catch {
      /* private mode or full: keep in memory */
    }
    this.listeners.forEach((l) => l());
  }

  destroy() {
    if (typeof window !== "undefined") window.removeEventListener("storage", this.onStorage);
    this.listeners.clear();
  }
}

let shared: LocalLibrary | null = null;
export const library = () => (shared ??= new LocalLibrary());

/** Rename a board that isn't open: load its local copy, set the name, close. Peers get it next sync. */
export async function renameClosedBoard(id: string, name: string) {
  const store = new BoardStore(id);
  try {
    await store.whenLoaded;
    store.setName(name);
    // Let y-indexeddb write the update before closing.
    await new Promise((r) => setTimeout(r, 50));
  } finally {
    store.destroy();
  }
}

/** Delete this browser's copy of a board (its y-indexeddb database). */
export function deleteLocalBoard(id: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve();
    const req = indexedDB.deleteDatabase(id);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
