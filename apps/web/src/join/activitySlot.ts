/**
 * The activity screens (ActivityHost, every kind's participant UI and activity.css) load as a
 * separate chunk, so the join page's first load stays small (scripts/check-join-bundle.mjs
 * caps the static graph). main.tsx fills this slot with a dynamic import; tests and the board's
 * participant panel import ActivityHost directly.
 */
import { useSyncExternalStore, type ComponentType } from "react";
import type { ActivityHostProps } from "./ActivityHost";

let host: ComponentType<ActivityHostProps> | null = null;
const listeners = new Set<() => void>();

export function setActivityHost(c: ComponentType<ActivityHostProps>) {
  host = c;
  for (const l of [...listeners]) l();
}

export function useActivityHost(): ComponentType<ActivityHostProps> | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => host,
  );
}
