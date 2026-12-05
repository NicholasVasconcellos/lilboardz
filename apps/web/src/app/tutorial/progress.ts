/**
 * Tutorial progress: which lessons are done. Per device, in localStorage; never synced and
 * not board data (same reasoning as prefs/toolbarLayout.ts). The MCP server has nothing to expose here.
 */
import { useSyncExternalStore } from "react";
import { LESSON_ID_RE } from "@open-board/schema";

export const TUTORIAL_KEY = "ob:tutorial";
const MAX_DONE = 64;

export interface TutorialProgress {
  v: 1;
  /** The tutorial was opened at least once on this device. */
  seen: boolean;
  /** Finished lesson ids. Unknown but well-formed ids are kept: a gated lesson may come back. */
  done: string[];
}

const EMPTY: TutorialProgress = Object.freeze({ v: 1, seen: false, done: [] }) as TutorialProgress;

export function normalizeProgress(v: unknown): TutorialProgress {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const done: string[] = [];
  if (Array.isArray(o.done)) {
    for (const id of o.done) {
      if (typeof id === "string" && LESSON_ID_RE.test(id) && !done.includes(id)) done.push(id);
      if (done.length >= MAX_DONE) break;
    }
  }
  return { v: 1, seen: o.seen === true, done };
}

export function parseProgress(raw: string | null | undefined): TutorialProgress {
  if (!raw) return { ...EMPTY, done: [] };
  try {
    return normalizeProgress(JSON.parse(raw));
  } catch {
    return { ...EMPTY, done: [] };
  }
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class TutorialProgressStore {
  private value: TutorialProgress;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: Storage | null = defaultStorage()) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(TUTORIAL_KEY) ?? null;
    } catch {
      /* storage blocked */
    }
    this.value = parseProgress(raw);
  }

  get = (): TutorialProgress => this.value;

  private set(next: TutorialProgress) {
    const n = normalizeProgress(next);
    if (JSON.stringify(n) === JSON.stringify(this.value)) return;
    this.value = n;
    try {
      this.storage?.setItem(TUTORIAL_KEY, JSON.stringify(n));
    } catch {
      /* quota or blocked: keep it for this session */
    }
    for (const f of this.listeners) f();
  }

  markSeen() {
    this.set({ ...this.value, seen: true });
  }

  markDone(id: string) {
    if (this.value.done.includes(id)) return;
    this.set({ ...this.value, done: [...this.value.done, id] });
  }

  /** Clears finished lessons; keeps `seen`. */
  reset() {
    this.set({ ...this.value, done: [] });
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
}

export const tutorialProgress = new TutorialProgressStore();
export const useTutorialProgress = () => useSyncExternalStore(tutorialProgress.subscribe, tutorialProgress.get);
