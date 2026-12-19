/**
 * Custom keyboard shortcuts (Settings > Advanced). Per device, in localStorage.
 * Never synced to the board: it's how one person's keyboard works, not board data,
 * so the MCP server has nothing to read or write here (plan 01b §8).
 */
import { useSyncExternalStore } from "react";
import {
  KEY_OVERRIDES_VERSION,
  allChordsOf,
  applyOverrides,
  canRebind,
  getBinding,
  overrideConflicts,
  sameChord,
  sanitizeOverrides,
  withChordRemoved,
  type ActionId,
  type ChordClash,
  type KeyBinding,
  type KeyOverrideMap,
  type KeyPlatform,
} from "@open-board/schema/keymap";
import { setKeyOverrides } from "../engine/keymap";
import { platform } from "../engine/platform";

export const KEYS_KEY = "ob:keys";

type Storage_ = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function safeStorage(): Storage_ | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Stored value -> clean overrides. Bad JSON or another version gives none. */
export function parseKeyOverrides(raw: string | null | undefined): KeyOverrideMap {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as { v?: unknown; keys?: unknown };
    if (!v || typeof v !== "object" || v.v !== KEY_OVERRIDES_VERSION) return {};
    return sanitizeOverrides(v.keys).overrides;
  } catch {
    return {};
  }
}

/** Same presses in the same order, compared normalized ("ctrl+z" is "mod+z" on Mac). */
const sameList = (b: KeyBinding, a: readonly string[], c: readonly string[], p: KeyPlatform) =>
  a.length === c.length && a.every((x, i) => sameChord(b, x, c[i]!, p));

export class KeyOverridesStore {
  private map: KeyOverrideMap = {};
  private listeners = new Set<() => void>();

  constructor(private readonly storage: Storage_ | null = safeStorage()) {
    this.map = parseKeyOverrides(this.read());
    setKeyOverrides(this.map);
    if (typeof window !== "undefined") window.addEventListener("storage", this.onStorage);
  }

  private read(): string | null {
    try {
      return this.storage?.getItem(KEYS_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private onStorage = (e: StorageEvent) => {
    if (e.key !== KEYS_KEY) return;
    this.map = parseKeyOverrides(e.newValue);
    setKeyOverrides(this.map);
    this.emit();
  };

  private emit() {
    for (const l of this.listeners) l();
  }

  private write(next: Record<string, readonly string[]>) {
    // An override equal to the entry's shown defaults is not stored.
    for (const [id, chords] of Object.entries(next)) {
      const b = getBinding(id as ActionId);
      const p = platform();
      const defaults = (p === "mac" && b.mac) || b.keys || [];
      if (sameList(b, chords, defaults, p) && !b.aliases?.length) delete next[id];
    }
    this.map = sanitizeOverrides(next).overrides;
    try {
      if (Object.keys(this.map).length) this.storage?.setItem(KEYS_KEY, JSON.stringify({ v: KEY_OVERRIDES_VERSION, keys: this.map }));
      else this.storage?.removeItem(KEYS_KEY);
    } catch {
      /* quota or blocked storage: keep the change for this session */
    }
    setKeyOverrides(this.map);
    this.emit();
  }

  get(): KeyOverrideMap {
    return this.map;
  }

  /** Give `id` the single key `chord`; take that key away from each action in `replace`. */
  rebind(id: ActionId, chord: string, replace: readonly ActionId[] = []) {
    const next: Record<string, readonly string[]> = { ...this.map, [id]: [chord] };
    for (const other of replace) {
      if (other === id) continue;
      next[other] = withChordRemoved(effective(other, this.map), chord, platform());
    }
    this.write(next);
  }

  /** Back to the default keys; take those default keys away from each action in `replace`. */
  reset(id: ActionId, replace: readonly ActionId[] = []) {
    const next: Record<string, readonly string[]> = { ...this.map };
    delete next[id];
    const p = platform();
    const defs = allChordsOf(getBinding(id), p);
    for (const other of replace) {
      if (other === id) continue;
      let b = effective(other, this.map);
      for (const d of defs) b = { ...b, keys: withChordRemoved(b, d, p), mac: undefined, aliases: undefined };
      next[other] = b.keys ?? [];
    }
    this.write(next);
  }

  /** Actions whose custom keys would clash with any of `id`'s default keys on reset. */
  resetConflicts(id: ActionId): ChordClash[] {
    const others: Record<string, readonly string[]> = { ...this.map };
    delete others[id];
    const out: ChordClash[] = [];
    for (const [a, b, chord] of overrideConflicts(others, platform())) {
      if (a !== id && b !== id) continue;
      const other = a === id ? b : a;
      if (!Object.prototype.hasOwnProperty.call(others, other) || out.some((x) => x.id === other)) continue;
      const ob = getBinding(other as ActionId);
      out.push({ id: other, label: ob.label, chord, canReplace: canRebind(ob) });
    }
    return out;
  }

  resetAll() {
    this.write({});
  }

  count(): number {
    return Object.keys(this.map).length;
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  destroy() {
    if (typeof window !== "undefined") window.removeEventListener("storage", this.onStorage);
  }
}

/** `id`'s entry with its override applied the same way dispatch and conflict checks see it. */
function effective(id: ActionId, o: KeyOverrideMap) {
  const b = getBinding(id);
  return Object.prototype.hasOwnProperty.call(o, id) ? applyOverrides({ [id]: o[id]! }, [b])[0]! : b;
}

export const keyOverridesStore = new KeyOverridesStore();

export function useKeyOverrides(): KeyOverrideMap {
  return useSyncExternalStore(keyOverridesStore.subscribe, () => keyOverridesStore.get());
}
