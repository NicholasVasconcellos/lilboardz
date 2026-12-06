import type { BoardTheme } from "../theme";
import { classic } from "./classic";

const BG = "#15171c";
const PANEL = "#1f2228";
const INK = "#e6e8ec";
const MUTED = "#a3a8b2";
const ACCENT = "#8aa2ff";

/**
 * Dark: low-glare charcoal canvas, luminous strokes, muted sticky notes.
 *
 * "black" and "white" are inverted on purpose: black = light ink (so default
 * text, arrows and strokes stay readable) and white = a raised dark surface
 * (so "white" fills don't glare). Contrast targets (checked in dark.test.ts):
 * text >= 4.5:1 (WCAG AA), strokes and UI marks >= 3:1 against the canvas.
 */
export const dark: BoardTheme = {
  ...classic,
  id: "dark",
  name: "Dark",
  description: "Low-glare charcoal canvas with luminous accents.",
  mode: "dark",
  fonts: {
    ...classic.fonts,
    mono: `"JetBrains Mono", "Cascadia Code", ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
  },
  typography: {
    sticky: { font: "sans", weight: 500, boldWeight: 800, letterSpacing: 0.005, lineHeight: 1.35 },
    geo: { font: "mono", weight: 400, boldWeight: 700, letterSpacing: -0.01, lineHeight: 1.35 },
    text: { font: "sans", weight: 500, boldWeight: 800, letterSpacing: 0.005, lineHeight: 1.35 },
    label: { font: "mono", weight: 500, boldWeight: 700, letterSpacing: 0, lineHeight: 1.3 },
  },
  canvas: {
    background: { kind: "solid", color: BG },
    grid: { kind: "dots", color: "#343842", size: 24 },
  },
  palette: {
    yellow: { solid: "#f5c542", semi: "#3d3418", note: "#e9c45a", noteText: "#231c08" },
    orange: { solid: "#ff9a4d", semi: "#43291a", note: "#f0a66a", noteText: "#26170a" },
    red: { solid: "#ff6b6b", semi: "#46201f", note: "#f08a84", noteText: "#2a0f0e" },
    pink: { solid: "#f27ab8", semi: "#43202f", note: "#eb9cc6", noteText: "#2a0f1d" },
    violet: { solid: "#a88bff", semi: "#2e2547", note: "#bba6f5", noteText: "#1b1230" },
    blue: { solid: "#6f95ff", semi: "#1f2b4a", note: "#93acf2", noteText: "#0f1a33" },
    "light-blue": { solid: "#4cc3f0", semi: "#173543", note: "#8dd3ee", noteText: "#0b222b" },
    green: { solid: "#4cc77a", semi: "#183627", note: "#86d3a2", noteText: "#0c2416" },
    "light-green": { solid: "#a6dc4f", semi: "#2a3617", note: "#bfe38a", noteText: "#1a250a" },
    grey: { solid: "#9aa0aa", semi: "#2b2e34", note: "#a9adb5", noteText: "#1a1c20" },
    black: { solid: INK, semi: "#2c2f36", note: "#5a5f6a", noteText: "#f5f6f8" },
    white: { solid: "#3a3e47", semi: "#2a2d34", note: "#d9dce2", noteText: "#1d1f23" },
  },
  ink: { text: INK, labelBg: BG, outline: "#5a606c" },
  sticky: { radius: 2, shadow: { color: "rgba(0, 0, 0, 0.45)", x: 0, y: 4, blur: 10 } },
  geo: {},
  frame: { fill: "#1b1e24", border: "#3e434d", label: MUTED },
  line: {},
  canvasUi: { selection: ACCENT, handleFill: PANEL, snapGuide: "#ff922b" },
  // ACCENT (#8aa2ff) with alpha.
  hover: { ring: { color: "rgba(138, 162, 255, 0.8)", width: 1 }, glow: { color: "rgba(138, 162, 255, 0.55)", blur: 20 }, fadeMs: 120 },
  ui: {
    bg: BG, panel: PANEL, line: "#33373f", ink: INK, muted: MUTED,
    accent: ACCENT, accentSoft: "#2a3358", error: "#ff8787", warn: "#f2c14e", radius: 12,
    shadow: "0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 24px rgba(0, 0, 0, 0.45)", blur: 0, font: "sans",
  },
  defaults: {
    sticky: { color: "yellow", font: "sans" },
    geo: { color: "black", fill: "white", dash: "solid", font: "mono" },
    text: { color: "black", font: "sans" },
    arrow: { color: "black", dash: "solid", kind: "straight" },
    draw: { color: "black" },
  },
};
