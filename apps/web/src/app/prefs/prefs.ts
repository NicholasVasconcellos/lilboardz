/**
 * Per-device preferences, kept in localStorage. Never synced to the board:
 * one person's settings don't change what others see.
 */

export type InputMode = "auto" | "mouse" | "trackpad";
export type InputDevice = "mouse" | "trackpad";

export interface Prefs {
  /** How the wheel behaves: mouse = wheel zooms, trackpad = two fingers pan and pinch zooms. */
  input: InputMode;
  /** Snap moving shapes to other shapes' edges and centers. */
  snapping: boolean;
  /** Dot grid on the canvas. */
  grid: boolean;
  /** Small map of the board in the corner. */
  minimap: boolean;
  /** Pop-ups when people join or leave. */
  notifications: boolean;
  /** Turn off animations and transitions. */
  reducedMotion: boolean;
  /** Stronger borders and text. */
  highContrast: boolean;
}

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  input: "auto",
  snapping: true,
  grid: true,
  minimap: false,
  notifications: true,
  reducedMotion: false,
  highContrast: false,
});

export const PREFS_KEY = "ob:prefs";
const INPUT_MODES: readonly InputMode[] = ["auto", "mouse", "trackpad"];
const BOOL_KEYS = ["snapping", "grid", "minimap", "notifications", "reducedMotion", "highContrast"] as const;

/** Prefs from stored JSON; unknown or bad fields fall back to defaults. */
export function parsePrefs(raw: string | null | undefined): Prefs {
  const out: Prefs = { ...DEFAULT_PREFS };
  if (!raw) return out;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!v || typeof v !== "object") return out;
  const o = v as Record<string, unknown>;
  if (INPUT_MODES.includes(o.input as InputMode)) out.input = o.input as InputMode;
  for (const k of BOOL_KEYS) if (typeof o[k] === "boolean") out[k] = o[k] as boolean;
  return out;
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class PrefsStore {
  private value: Prefs;
  private listeners = new Set<() => void>();
  /** Device last seen on the wheel (for "Auto-detect"). */
  private detected: InputDevice = "mouse";

  constructor(private readonly storage: Storage | null = defaultStorage()) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(PREFS_KEY) ?? null;
    } catch {
      /* storage blocked */
    }
    this.value = parsePrefs(raw);
  }

  get = (): Prefs => this.value;

  set(patch: Partial<Prefs>) {
    const next = parsePrefs(JSON.stringify({ ...this.value, ...patch }));
    if (JSON.stringify(next) === JSON.stringify(this.value)) return;
    this.value = next;
    try {
      this.storage?.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* quota or blocked: keep it for this session */
    }
    this.emit();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getDetected = (): InputDevice => this.detected;
  setDetected(d: InputDevice) {
    if (d === this.detected) return;
    this.detected = d;
    this.emit();
  }

  /** The device the wheel should act as right now. */
  device(): InputDevice {
    return this.value.input === "auto" ? this.detected : this.value.input;
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}

/** The app's one preferences store. */
export const prefs = new PrefsStore();
