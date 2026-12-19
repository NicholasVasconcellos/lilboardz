/**
 * Activity cards whose question is being edited and is empty right now (plan 01, 3.5).
 * The schema needs a non-empty title, so the board keeps the old one while the editor shows
 * "Add a question"; Start reads this to stay disabled meanwhile. Per tab, UI state only.
 */
import { useSyncExternalStore } from "react";

const empty = new Set<string>();
const listeners = new Set<() => void>();

export function setEmptyTitle(id: string, on: boolean) {
  if (empty.has(id) === on) return;
  if (on) empty.add(id);
  else empty.delete(id);
  for (const l of [...listeners]) l();
}

export function useEmptyTitle(id: string): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => empty.has(id),
  );
}

export const isEmptyTitle = (id: string) => empty.has(id);
