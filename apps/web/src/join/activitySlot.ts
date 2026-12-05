/**
 * The activity screens (ActivityHost, background activity screens, every kind's participant UI
 * and activity.css) load as a separate chunk, so the join page's first load stays small
 * (scripts/check-join-bundle.mjs caps the static graph). main.tsx fills these slots with a
 * dynamic import; tests and the board's participant panel import ActivityHost directly.
 */
import { useSyncExternalStore, type ComponentType } from "react";
import type { ActivityHostProps } from "./ActivityHost";
import type { BackgroundUi } from "./Background";

function slot<T>() {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  return {
    set(v: T) {
      value = v;
      for (const l of [...listeners]) l();
    },
    use(): T | null {
      return useSyncExternalStore(
        (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        () => value,
      );
    },
  };
}

const hostSlot = slot<ComponentType<ActivityHostProps>>();
const bgSlot = slot<BackgroundUi>();

export const setActivityHost = hostSlot.set;
export const useActivityHost = hostSlot.use;
/** Background activities (Q&A): screen, bar button, and which kinds have a screen. */
export const setBackgroundUi = bgSlot.set;
export const useBackgroundUi = bgSlot.use;
