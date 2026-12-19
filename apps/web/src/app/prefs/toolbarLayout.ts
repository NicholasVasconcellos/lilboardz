/**
 * Bottom toolbar layout: item order and hidden items. Per device, in localStorage.
 * Never synced to the board, so the MCP server has nothing to expose here: it's how one
 * person's chrome looks, not board data.
 */
import { useSyncExternalStore } from "react";

export const TOOLBAR_ITEMS = [
  "select", "hand", "sticky", "text", "geo", "arrow", "draw", "eraser", "frame", "comment", "emoji", "shapes",
] as const;
export type ToolbarItemId = (typeof TOOLBAR_ITEMS)[number];

/** Items that can't be hidden. */
export const LOCKED: ReadonlySet<ToolbarItemId> = new Set<ToolbarItemId>(["select"]);

export interface ToolbarLayout {
  /** Every item id, in bar order. Hidden ones keep their slot. */
  order: ToolbarItemId[];
  /** Subset of `order` not shown on the bar. */
  hidden: ToolbarItemId[];
}

export const DEFAULT_LAYOUT: Readonly<ToolbarLayout> = Object.freeze({ order: [...TOOLBAR_ITEMS], hidden: [] });
export const TOOLBAR_KEY = "ob:toolbar";

const isId = (v: unknown): v is ToolbarItemId => typeof v === "string" && (TOOLBAR_ITEMS as readonly string[]).includes(v);

/** Clean any value into a valid layout: drop unknown and repeated ids, add new items at their default spot. */
export function normalizeLayout(v: unknown): ToolbarLayout {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const order: ToolbarItemId[] = [];
  for (const id of Array.isArray(o.order) ? o.order : []) if (isId(id) && !order.includes(id)) order.push(id);
  // Items the stored layout doesn't know (added in a later version): put each after its default predecessor.
  TOOLBAR_ITEMS.forEach((id, i) => {
    if (order.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = order.indexOf(TOOLBAR_ITEMS[j]!);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    order.splice(at, 0, id);
  });
  const hidden: ToolbarItemId[] = [];
  for (const id of Array.isArray(o.hidden) ? o.hidden : []) if (isId(id) && !LOCKED.has(id) && !hidden.includes(id)) hidden.push(id);
  return { order, hidden };
}

export function parseLayout(raw: string | null | undefined): ToolbarLayout {
  if (!raw) return normalizeLayout(DEFAULT_LAYOUT);
  try {
    return normalizeLayout(JSON.parse(raw));
  } catch {
    return normalizeLayout(DEFAULT_LAYOUT);
  }
}

export const visibleItems = (l: ToolbarLayout) => l.order.filter((id) => !l.hidden.includes(id));
export const hiddenItems = (l: ToolbarLayout) => l.order.filter((id) => l.hidden.includes(id));

/** Move `id` to position `to` among the visible items (clamped). Hidden items keep their relative spots. */
export function moveItem(l: ToolbarLayout, id: ToolbarItemId, to: number): ToolbarLayout {
  const vis = visibleItems(l).filter((x) => x !== id);
  const i = Math.max(0, Math.min(vis.length, Math.round(to)));
  const order = l.order.filter((x) => x !== id);
  // Insert right before the visible item now at slot i, or after the last visible one.
  const before = vis[i];
  const after = vis[i - 1];
  const at = before ? order.indexOf(before) : after ? order.indexOf(after) + 1 : 0;
  order.splice(at, 0, id);
  return { order, hidden: l.hidden.filter((x) => x !== id) };
}

export function hideItem(l: ToolbarLayout, id: ToolbarItemId): ToolbarLayout {
  if (LOCKED.has(id) || l.hidden.includes(id)) return l;
  return { order: [...l.order], hidden: [...l.hidden, id] };
}

/** Show a hidden item at visible position `at` (default: the end). */
export function showItem(l: ToolbarLayout, id: ToolbarItemId, at?: number): ToolbarLayout {
  return moveItem(l, id, at ?? Infinity);
}

export const sameLayout = (a: ToolbarLayout, b: ToolbarLayout) => JSON.stringify(normalizeLayout(a)) === JSON.stringify(normalizeLayout(b));
export const isDefault = (l: ToolbarLayout) => visibleItems(l).join() === TOOLBAR_ITEMS.join();

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class ToolbarLayoutStore {
  private value: ToolbarLayout;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: Storage | null = defaultStorage()) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(TOOLBAR_KEY) ?? null;
    } catch {
      /* storage blocked */
    }
    this.value = parseLayout(raw);
  }

  get = (): ToolbarLayout => this.value;

  set(l: ToolbarLayout) {
    const next = normalizeLayout(l);
    if (sameLayout(next, this.value)) return;
    this.value = next;
    try {
      this.storage?.setItem(TOOLBAR_KEY, JSON.stringify(next));
    } catch {
      /* quota or blocked: keep it for this session */
    }
    for (const f of this.listeners) f();
  }

  update(f: (l: ToolbarLayout) => ToolbarLayout) {
    this.set(f(this.value));
  }

  reset() {
    this.set({ order: [...TOOLBAR_ITEMS], hidden: [] });
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
}

/** The app's one toolbar layout. */
export const toolbarLayout = new ToolbarLayoutStore();
export const useToolbarLayout = () => useSyncExternalStore(toolbarLayout.subscribe, toolbarLayout.get);

// ---- "Customize toolbar" mode, shared with the main menu ----
let editing = false;
const editSubs = new Set<() => void>();
export function setToolbarEditing(v: boolean) {
  if (v === editing) return;
  editing = v;
  editSubs.forEach((f) => f());
}
export function useToolbarEditing() {
  return useSyncExternalStore((f) => (editSubs.add(f), () => editSubs.delete(f)), () => editing);
}
