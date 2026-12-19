/**
 * Unsaved editor problems that block Start, per activity card (plan 01, 3.5; #88, #121).
 * The board only gets valid defs, so an invalid edit (empty question, bad ranking row) is kept
 * in the editor and the card still holds the last valid def. Each source (the common title
 * field, or the kind's form) reports a short reason here; Start stays disabled while any is set.
 * Per tab, UI state only.
 */
import { useSyncExternalStore } from "react";

/** card id -> source -> reason. The title reason shows first, then others in set order. */
const reasons = new Map<string, Map<string, string>>();
const listeners = new Set<() => void>();

/** Set (or clear with null) the reason `source` blocks Start on card `id`. */
export function setNotReady(id: string, source: string, reason: string | null) {
  const cur = reasons.get(id);
  if ((cur?.get(source) ?? null) === reason) return;
  if (reason) {
    const m = cur ?? new Map<string, string>();
    m.set(source, reason);
    reasons.set(id, m);
  } else if (cur) {
    cur.delete(source);
    if (!cur.size) reasons.delete(id);
  }
  for (const l of [...listeners]) l();
}

/** First reason blocking Start on card `id`, or null. */
export function notReadyReason(id: string): string | null {
  const m = reasons.get(id);
  if (!m) return null;
  return m.get("title") ?? m.values().next().value ?? null;
}

export function useNotReady(id: string): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => notReadyReason(id),
  );
}

/** Title source: the question is emptied in the editor. */
export const EMPTY_TITLE_REASON = "Add a question";
export const setEmptyTitle = (id: string, on: boolean) => setNotReady(id, "title", on ? EMPTY_TITLE_REASON : null);
export const isEmptyTitle = (id: string) => reasons.get(id)?.has("title") ?? false;
