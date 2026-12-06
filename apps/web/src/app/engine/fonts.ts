/**
 * Webfont loading for themes with self-hosted fonts (e.g. Paper). Canvas text
 * drawn before a font loads uses the fallback, and measurements get cached, so
 * when theme fonts finish loading, listeners drop text metrics and redraw.
 */
import type { BoardTheme } from "@open-board/schema";
import { ACTIVE_THEME } from "./theme";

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

const unquote = (f: string) => f.trim().replace(/^["']|["']$/g, "").toLowerCase();

/** True when a font family is one the theme draws with (any of its font stacks). */
export function themeUsesFamily(t: BoardTheme, family: string): boolean {
  const f = unquote(family);
  return Object.values(t.fonts).some((stack) => stack.split(",").some((s) => unquote(s) === f));
}

/** `loadingdone` fires for any font on the page: only react when one of the active theme's faces loaded. */
function onLoadingDone(e: Event) {
  const faces = (e as Event & { fontfaces?: readonly FontFace[] }).fontfaces;
  if (!faces?.length || faces.some((f) => themeUsesFamily(ACTIVE_THEME, f.family))) fire();
}

let watching = false;
/** Called (once per frame at most) after theme fonts load. Returns an unsubscribe. */
export function onFontsChanged(fn: () => void): () => void {
  listeners.add(fn);
  if (!watching && typeof document !== "undefined" && document.fonts?.addEventListener) {
    watching = true;
    document.fonts.addEventListener("loadingdone", onLoadingDone);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && watching) {
      watching = false;
      document.fonts.removeEventListener("loadingdone", onLoadingDone);
    }
  };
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
