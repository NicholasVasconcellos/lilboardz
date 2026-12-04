import type { COLORS } from "@open-board/schema";

export type ColorName = (typeof COLORS)[number];
export type SizeName = "s" | "m" | "l" | "xl";

interface Swatch {
  /** Strokes, text and solid fills. */
  solid: string;
  /** Light ("semi") fill. */
  semi: string;
  /** Sticky note paper. */
  note: string;
  /** Text on the sticky note. */
  noteText: string;
}

/** Named palette (stored by name so a dark theme can map them later). */
export const PALETTE: Record<ColorName, Swatch> = {
  yellow: { solid: "#d9a400", semi: "#fdf3c4", note: "#ffe27a", noteText: "#2b2414" },
  orange: { solid: "#e8710a", semi: "#fde4cc", note: "#ffc38a", noteText: "#2e1d0e" },
  red: { solid: "#d93838", semi: "#fbd9d6", note: "#ffaaa3", noteText: "#2f1212" },
  pink: { solid: "#d6408f", semi: "#fbdcec", note: "#ffb8dc", noteText: "#2e1222" },
  violet: { solid: "#7a4fd6", semi: "#e9e0fb", note: "#d3c2ff", noteText: "#1f1433" },
  blue: { solid: "#2f5fd0", semi: "#dbe5fb", note: "#a9c4ff", noteText: "#111d36" },
  "light-blue": { solid: "#1f97c7", semi: "#d6f0fa", note: "#9fe0f7", noteText: "#0d2630" },
  green: { solid: "#2b8a4b", semi: "#d7efdf", note: "#9edcb2", noteText: "#0f2a18" },
  "light-green": { solid: "#6fae1f", semi: "#e6f5d0", note: "#cdf08c", noteText: "#1e2a0b" },
  grey: { solid: "#7b8089", semi: "#e8e9eb", note: "#dcdee2", noteText: "#202226" },
  black: { solid: "#1d1f23", semi: "#e3e4e6", note: "#3b3e45", noteText: "#f5f5f5" },
  white: { solid: "#ffffff", semi: "#ffffff", note: "#ffffff", noteText: "#1d1f23" },
};

export const COLOR_ORDER: ColorName[] = [
  "yellow", "orange", "red", "pink", "violet", "blue", "light-blue", "green", "light-green", "grey", "black", "white",
];

export const STROKE_WIDTH: Record<SizeName, number> = { s: 2, m: 3.5, l: 5, xl: 8 };
export const FONT_SIZE: Record<SizeName, number> = { s: 16, m: 22, l: 30, xl: 42 };
export const STICKY_FONT: Record<SizeName, number> = { s: 18, m: 24, l: 32, xl: 40 };
export const STICKY_MIN_FONT = 12;
export const DRAW_SIZE: Record<SizeName, number> = { s: 4, m: 7, l: 12, xl: 20 };
export const LINE_HEIGHT = 1.3;
export const FONT_FAMILY = `"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif`;
export const font = (px: number, weight = 400) => `${weight} ${px}px ${FONT_FAMILY}`;

export const CANVAS_BG = "#f6f5f1";
export const GRID_DOT = "#c2beb3";
export const ACCENT = "#3b5bdb";
export const SNAP_GUIDE = "#e8590c";
export const FRAME_BG = "#ffffff";
export const FRAME_BORDER = "#c9c6bd";
export const FRAME_LABEL = "#5c5f66";

export const STICKY_SIZE = 200;
export const STICKY_PADDING = 16;
export const GEO_PADDING = 12;
