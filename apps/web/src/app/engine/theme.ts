import { classic, isHexColor, type BoardTheme, type HexColor, type NamedColor, type Swatch } from "@open-board/schema";

/** A palette name (follows the theme) or a custom `#rrggbb` (fixed on every theme). */
export type ColorName = NamedColor | HexColor;
export type SizeName = "s" | "m" | "l" | "xl";

/**
 * Live palette for the active board theme (mutated in place by setActiveTheme,
 * so every importer sees the current theme). Records store color names.
 */
const NAMED: Record<NamedColor, Swatch> = structuredClone(classic.palette);

const mixHex = (hex: string, toward: [number, number, number], t: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (toward[i]! - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};
/** Relative luminance (sRGB), 0..1. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
/**
 * Swatch for a custom color: solid and note are the picked color itself (what you
 * pick is what you get); the light fill is a pale tint; note text picks contrast.
 */
export function customSwatch(hex: string): Swatch {
  const h = hex.toLowerCase();
  return { solid: h, semi: mixHex(h, [255, 255, 255], 0.78), note: h, noteText: luminance(h) > 0.32 ? "#1d1f23" : "#f5f5f5" };
}
const customCache = new Map<string, Swatch>();
/**
 * Live palette for the active board theme (mutated in place by setActiveTheme,
 * so every importer sees the current theme). Records store color names or custom
 * `#rrggbb` values; custom ones get a derived swatch. Unknown keys fall back to black.
 */
export const PALETTE = new Proxy(NAMED, {
  get(target, key) {
    if (typeof key !== "string") return undefined;
    if (key in target) return target[key as NamedColor];
    if (!isHexColor(key)) return target.black;
    let sw = customCache.get(key);
    if (!sw) {
      sw = customSwatch(key);
      if (customCache.size > 500) customCache.clear();
      customCache.set(key, sw);
    }
    return sw;
  },
  has(target, key) {
    return key in target || isHexColor(key);
  },
}) as Record<ColorName, Swatch>;

export const COLOR_ORDER: NamedColor[] = [
  "yellow", "orange", "red", "pink", "violet", "blue", "light-blue", "green", "light-green", "grey", "black", "white",
];

export const STROKE_WIDTH: Record<SizeName, number> = { s: 2, m: 3.5, l: 5, xl: 8 };
export const FONT_SIZE: Record<SizeName, number> = { s: 16, m: 22, l: 30, xl: 42 };
export const STICKY_FONT: Record<SizeName, number> = { s: 18, m: 24, l: 32, xl: 40 };
export const STICKY_MIN_FONT = 12;
export const DRAW_SIZE: Record<SizeName, number> = { s: 4, m: 7, l: 12, xl: 20 };
/** Fallback line height (the theme's typography sets the real one per kind of text). */
export const LINE_HEIGHT = 1.3;
/** Auto-fit text (stickies and shapes without their own font size). */
export const GEO_MIN_FONT = 10;
/** Auto-fit cap at size "m" (the size preset scales it: up to 72 x 1.6 at "xl"). */
export const AUTO_FIT_MAX = 72;
/** The size preset scales how big auto-fit text may grow. */
export const AUTO_FIT_SCALE: Record<SizeName, number> = { s: 0.75, m: 1, l: 1.3, xl: 1.6 };
/** Largest auto-fit font for a text box `innerH` tall at a size preset. */
export function autoFitMax(size: unknown, innerH: number): number {
  const k = AUTO_FIT_SCALE[size as SizeName] ?? 1;
  return Math.max(GEO_MIN_FONT, Math.min(AUTO_FIT_MAX, innerH * 0.4) * k);
}
// Live bindings: reassigned by setActiveTheme (ES module exports are live).
export let FONT_FAMILY = classic.fonts.sans;
export const font = (px: number, weight = 400) => `${weight} ${px}px ${FONT_FAMILY}`;

export let CANVAS_BG = (classic.canvas.background as { color: string }).color;
export let GRID_DOT = classic.canvas.grid.color;
export let ACCENT = classic.canvasUi.selection;
export let SNAP_GUIDE = classic.canvasUi.snapGuide;
export let HANDLE_FILL = classic.canvasUi.handleFill;
export let FRAME_BG = classic.frame.fill;
export let FRAME_BORDER = classic.frame.border;
export let FRAME_LABEL = classic.frame.label;
export let INK = classic.ink.text;
export let LABEL_BG = classic.ink.labelBg;
export let OUTLINE = classic.ink.outline ?? classic.frame.border;

/** The board theme everything renders with. */
export let ACTIVE_THEME: BoardTheme = classic;

const listeners = new Set<(t: BoardTheme) => void>();
/** Called after the active theme changes (caches, CSS vars). */
export function onThemeChange(fn: (t: BoardTheme) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setActiveTheme(t: BoardTheme) {
  if (t === ACTIVE_THEME) return;
  ACTIVE_THEME = t;
  for (const k of Object.keys(NAMED) as NamedColor[]) {
    delete NAMED[k].solidText;
    Object.assign(NAMED[k], t.palette[k]);
  }
  FONT_FAMILY = t.fonts.sans;
  const bg = t.canvas.background;
  CANVAS_BG = bg.kind === "linear" ? bg.stops[0]![1] : bg.color;
  GRID_DOT = t.canvas.grid.color;
  ACCENT = t.canvasUi.selection;
  SNAP_GUIDE = t.canvasUi.snapGuide;
  HANDLE_FILL = t.canvasUi.handleFill;
  FRAME_BG = t.frame.fill;
  FRAME_BORDER = t.frame.border;
  FRAME_LABEL = t.frame.label;
  INK = t.ink.text;
  LABEL_BG = t.ink.labelBg;
  OUTLINE = t.ink.outline ?? t.frame.border;
  for (const fn of listeners) fn(t);
}

export const STICKY_SIZE = 200;
export const STICKY_PADDING = 16;
export const GEO_PADDING = 12;

/**
 * Theme defaults for a new shape: `strokeWidth` when the theme sets a border
 * width, and the theme's `fillColor` while the shape uses the theme's default
 * color (a picked color fills with itself).
 */
export function geoStrokeDefault(color?: string): { strokeWidth?: number; fillColor?: NamedColor } {
  const d = ACTIVE_THEME.defaults.geo;
  const out: { strokeWidth?: number; fillColor?: NamedColor } = {};
  if (d.strokeWidth !== undefined) out.strokeWidth = d.strokeWidth;
  if (d.fillColor && color === d.color) out.fillColor = d.fillColor;
  return out;
}

/** Swatch for any stored color (palette name, custom hex, or junk → black). */
export const swatch = (c: unknown): Swatch => (PALETTE as unknown as Record<string, Swatch>)[typeof c === "string" ? c : "black"]!;
