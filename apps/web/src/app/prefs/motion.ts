/** Reduced motion: the "Reduce motion" pref or the OS setting. One place for canvas and UI code. */
import { prefs as defaultPrefs, type PrefsStore } from "./prefs";

const QUERY = "(prefers-reduced-motion: reduce)";

function media(): MediaQueryList | null {
  try {
    return typeof matchMedia === "function" ? matchMedia(QUERY) : null;
  } catch {
    return null;
  }
}

/** True when animations should not run. */
export function motionOff(store: Pick<PrefsStore, "get"> = defaultPrefs): boolean {
  if (store.get().reducedMotion) return true;
  return !!media()?.matches;
}

/** Calls `fn` when `motionOff()` may have changed (pref toggled or OS setting changed). Returns unsubscribe. */
export function onMotionChange(fn: () => void, store: Pick<PrefsStore, "get" | "subscribe"> = defaultPrefs): () => void {
  let last = store.get().reducedMotion;
  const offPrefs = store.subscribe(() => {
    const next = store.get().reducedMotion;
    if (next !== last) {
      last = next;
      fn();
    }
  });
  const mq = media();
  mq?.addEventListener?.("change", fn);
  return () => {
    offPrefs();
    mq?.removeEventListener?.("change", fn);
  };
}
