/**
 * Per-device default styles for new objects, kept in localStorage. Layered over the
 * board's defaults and the theme's (see resolveStyleDefaults in @open-board/schema).
 */
import { STYLE_TYPES, parseStyleDefaults, patchStyleDefaults, type StyleDefaults, type StyleType } from "@open-board/schema";

export const STYLE_DEFAULTS_KEY = "ob:styleDefaults";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class StyleDefaultsStore {
  private value: StyleDefaults;
  private listeners = new Set<() => void>();

  /** `events` gets `storage` events, so another tab's changes show here (default: window, with real storage). */
  constructor(
    private readonly storage: Storage | null = defaultStorage(),
    events: Pick<EventTarget, "addEventListener"> | null = storage && typeof window !== "undefined" ? window : null,
  ) {
    this.value = this.load();
    events?.addEventListener("storage", (e) => {
      const key = (e as StorageEvent).key;
      if (key !== STYLE_DEFAULTS_KEY && key !== null) return;
      const next = this.load();
      if (JSON.stringify(next) === JSON.stringify(this.value)) return;
      this.value = next;
      for (const l of this.listeners) l();
    });
  }

  private load(): StyleDefaults {
    let v: unknown = null;
    try {
      const raw = this.storage?.getItem(STYLE_DEFAULTS_KEY);
      if (raw) v = JSON.parse(raw);
    } catch {
      /* blocked storage or bad JSON */
    }
    return parseStyleDefaults(v);
  }

  /** Current defaults; the same object until they change. */
  get = (): StyleDefaults => this.value;

  /** Partial update (see patchStyleDefaults): null clears a key, a type, or everything. Throws on invalid input. */
  set(patch: unknown) {
    this.replace(patchStyleDefaults(this.value, patch));
  }

  /** Clear one type, or everything. */
  reset(type?: StyleType) {
    this.set(type ? { [type]: null } : null);
  }

  /** True when this device sets any defaults (for one type, or any). */
  has(type?: StyleType): boolean {
    return type ? !!this.value[type] : STYLE_TYPES.some((t) => !!this.value[t]);
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private replace(next: StyleDefaults) {
    if (JSON.stringify(next) === JSON.stringify(this.value)) return;
    this.value = next;
    try {
      this.storage?.setItem(STYLE_DEFAULTS_KEY, JSON.stringify(next));
    } catch {
      /* quota or blocked: keep it for this session */
    }
    for (const l of this.listeners) l();
  }
}

/** In-memory store (tests, or when the app must not touch localStorage). */
export const memoryStyleDefaults = () => new StyleDefaultsStore(null);

export const styleDefaults = new StyleDefaultsStore();
