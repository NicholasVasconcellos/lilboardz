import { classic, type BoardTheme, type COLORS, type Swatch } from "@open-board/schema";

export type ColorName = (typeof COLORS)[number];
export type SizeName = "s" | "m" | "l" | "xl";

/**
 * Live palette for the active board theme (mutated in place by setActiveTheme,
 * so every importer sees the current theme). Records store color names.
 */
export const PALETTE: Record<ColorName, Swatch> = structuredClone(classic.palette);

export const COLOR_ORDER: ColorName[] = [
  "yellow", "orange", "red", "pink", "violet", "blue", "light-blue", "green", "light-green", "grey", "black", "white",
];

export const STROKE_WIDTH: Record<SizeName, number> = { s: 2, m: 3.5, l: 5, xl: 8 };
export const FONT_SIZE: Record<SizeName, number> = { s: 16, m: 22, l: 30, xl: 42 };
export const STICKY_FONT: Record<SizeName, number> = { s: 18, m: 24, l: 32, xl: 40 };
export const STICKY_MIN_FONT = 12;
export const DRAW_SIZE: Record<SizeName, number> = { s: 4, m: 7, l: 12, xl: 20 };
export const LINE_HEIGHT = 1.3;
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
  for (const k of Object.keys(PALETTE) as ColorName[]) Object.assign(PALETTE[k], t.palette[k]);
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

/** `{ font }` for a new shape of this type under the active theme (empty for the plain sans default). */
export function themeFont(type: "sticky" | "geo" | "text"): { font?: "serif" | "mono" | "hand" } {
  const f = ACTIVE_THEME.defaults[type].font;
  return f && f !== "sans" ? { font: f } : {};
}

/** `{ strokeWidth }` when the active theme sets a default border width for shapes. */
export function geoStrokeDefault(): { strokeWidth?: number } {
  const w = ACTIVE_THEME.defaults.geo.strokeWidth;
  return w === undefined ? {} : { strokeWidth: w };
}
