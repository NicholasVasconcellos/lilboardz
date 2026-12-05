/**
 * Webfont loading for themes with self-hosted fonts (e.g. Paper). Canvas text
 * drawn before a font loads uses the fallback, and measurements get cached, so
 * when theme fonts finish loading, listeners drop text metrics and redraw.
 */
import type { BoardTheme } from "@open-board/schema";

const listeners = new Set<() => void>();
let queued = false;

function fire() {
  if (queued) return;
  queued = true;
  const run = () => {
    queued = false;
    for (const fn of listeners) fn();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else queueMicrotask(run);
}

let watching = false;
/** Called (once per frame at most) after theme fonts load. Returns an unsubscribe. */
export function onFontsChanged(fn: () => void): () => void {
  listeners.add(fn);
  if (!watching && typeof document !== "undefined" && document.fonts?.addEventListener) {
    watching = true;
    document.fonts.addEventListener("loadingdone", fire);
  }
  return () => listeners.delete(fn);
}

/** The font shorthands a theme draws its canvas text with (`<weight> 16px <stack>`). */
export function themeFontSpecs(t: BoardTheme): string[] {
  const out = new Set<string>();
  for (const ty of Object.values(t.typography)) {
    out.add(`${ty.weight} 16px ${t.fonts[ty.font]}`);
    out.add(`${ty.boldWeight} 16px ${t.fonts[ty.font]}`);
  }
  if (t.frame.title) out.add(`${t.frame.title.weight} 16px ${t.fonts[t.frame.title.font]}`);
  // Any slot a shape can pick (e.g. font: "hand"), regular and bold; system stacks load nothing.
  for (const stack of Object.values(t.fonts)) {
    out.add(`400 16px ${stack}`);
    out.add(`700 16px ${stack}`);
  }
  return [...out];
}

const loaded = new WeakMap<BoardTheme, Promise<void>>();
/**
 * Load a theme's fonts (no-op for system fonts or without the Font Loading API).
 * Resolves when done or after `timeout` ms, whichever is first; never rejects.
 */
export function ensureThemeFonts(t: BoardTheme, timeout = 3000): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return Promise.resolve();
  let p = loaded.get(t);
  if (!p) {
    p = Promise.all(themeFontSpecs(t).map((f) => document.fonts.load(f).catch(() => []))).then((faces) => {
      if (faces.some((f) => f.length)) fire();
    });
    loaded.set(t, p);
  }
  return Promise.race([p, new Promise<void>((r) => setTimeout(r, timeout))]);
}
