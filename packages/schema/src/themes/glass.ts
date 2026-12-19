import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Glass (glassmorphism, professional).
 *
 * Cool frosted look: soft blue/violet light blobs behind the canvas, see-through
 * frosted sticky notes and shapes (what lies behind them shows blurred through a
 * light tint, with a top sheen and a bright rim), frosted blurred toolbars, and
 * soft wide shadows cast outside the glass only. Colors are slightly cooler and calmer than Classic so the
 * board reads as a polished work tool, not a toy.
 */
export const glass: BoardTheme = {
  id: "glass",
  name: "Glass",
  description: "Frosted translucent panels on a soft gradient. Calm and professional.",
  mode: "light",
  canvas: {
    // Blobs are cheap (a few radial gradients per frame) and give the frosted
    // panels something to blur against.
    background: {
      kind: "blobs",
      color: "#eef1f8",
      blobs: [
        { x: 0.08, y: 0.1, r: 0.55, color: "rgba(129, 156, 255, 0.42)" },
        { x: 0.92, y: 0.18, r: 0.5, color: "rgba(186, 150, 255, 0.34)" },
        { x: 0.78, y: 0.95, r: 0.6, color: "rgba(110, 214, 232, 0.32)" },
        { x: 0.15, y: 0.9, r: 0.45, color: "rgba(255, 180, 214, 0.22)" },
      ],
    },
    grid: { kind: "dots", color: "rgba(60, 72, 110, 0.18)", size: 24 },
  },
  palette: {
    yellow: { solid: "#c99a06", semi: "#fdecaa", note: "#ffef9e", noteText: "#2a2410" },
    orange: { solid: "#e0701a", semi: "#ffd6b4", note: "#ffd0a6", noteText: "#2d1a0b" },
    red: { solid: "#d6455a", semi: "#ffc8d0", note: "#ffc0ca", noteText: "#2e1016" },
    pink: { solid: "#cf4a9b", semi: "#facde8", note: "#fbcde8", noteText: "#2c1023" },
    violet: { solid: "#6d5ae6", semi: "#dcd4ff", note: "#dcd4ff", noteText: "#1c1540" },
    blue: { solid: "#3a63e0", semi: "#ccdbff", note: "#cbdaff", noteText: "#101c3e" },
    "light-blue": { solid: "#1b93c4", semi: "#c4ecfa", note: "#c4ecfa", noteText: "#0b2531" },
    green: { solid: "#1f9a66", semi: "#c4eed8", note: "#bdeccf", noteText: "#0b2a1c" },
    "light-green": { solid: "#62a92c", semi: "#def4c4", note: "#def4c4", noteText: "#1b2a0c" },
    grey: { solid: "#6b7389", semi: "#e2e6f0", note: "#e3e7f0", noteText: "#1e2230" },
    black: { solid: "#1c2233", semi: "#d6dbe8", note: "#99a1bd", noteText: "#0d101a" },
    white: { solid: "#ffffff", semi: "#ffffff", note: "#ffffff", noteText: "#1c2233" },
  },
  fonts: {
    ...classic.fonts,
    sans: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", sans-serif`,
  },
  typography: {
    sticky: { font: "sans", weight: 500, boldWeight: 700, letterSpacing: -0.015, lineHeight: 1.25 },
    geo: { font: "sans", weight: 500, boldWeight: 700, letterSpacing: -0.015, lineHeight: 1.25 },
    text: { font: "sans", weight: 400, boldWeight: 650, letterSpacing: -0.01, lineHeight: 1.3 },
    label: { font: "sans", weight: 600, boldWeight: 700, letterSpacing: -0.01, lineHeight: 1.25 },
  },
  ink: { text: "#1c2233", labelBg: "rgba(255, 255, 255, 0.85)" },
  sticky: {
    radius: 14,
    shadow: { color: "rgba(60, 72, 160, 0.18)", x: 0, y: 8, blur: 24 },
    glass: { alpha: 0.42, blur: 14, sheen: 0.35, highlight: "rgba(255, 255, 255, 0.85)" },
    border: null,
  },
  geo: {
    radius: 12,
    shadow: { color: "rgba(40, 52, 100, 0.10)", x: 0, y: 6, blur: 18 },
    glass: { alpha: 0.34, blur: 12, sheen: 0.3, highlight: "rgba(255, 255, 255, 0.75)" },
  },
  frame: {
    radius: 18,
    shadow: { color: "rgba(40, 52, 100, 0.08)", x: 0, y: 10, blur: 30 },
    glass: { alpha: 0.22, blur: 18, sheen: 0.2, highlight: "rgba(255, 255, 255, 0.8)" },
    fill: "rgba(255, 255, 255, 0.6)",
    border: "rgba(255, 255, 255, 0.85)",
    label: "#4a5270",
  },
  line: { shadow: { color: "rgba(40, 52, 100, 0.12)", x: 0, y: 2, blur: 6 } },
  canvasUi: { selection: "#5b6cff", handleFill: "rgba(255, 255, 255, 0.95)", snapGuide: "#e2549a" },
  hover: { ring: { color: "rgba(255, 255, 255, 0.9)", width: 1.5 }, glow: { color: "rgba(91, 108, 255, 0.45)", blur: 18 }, fadeMs: 120 },
  ui: {
    bg: "#eef1f8",
    panel: "rgba(255, 255, 255, 0.58)",
    line: "rgba(255, 255, 255, 0.75)",
    ink: "#1c2233",
    muted: "#5c6480",
    accent: "#5b6cff",
    accentSoft: "rgba(91, 108, 255, 0.14)",
    error: "#c92a2a",
    warn: "#8a5a00",
    radius: 16,
    shadow: "inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 1px 2px rgba(28, 34, 51, 0.06), 0 10px 30px rgba(40, 52, 100, 0.14)",
    blur: 18,
    font: "sans",
  },
  defaults: {
    sticky: { color: "light-blue", font: "sans" },
    geo: { color: "blue", fill: "semi", dash: "solid", font: "sans", strokeWidth: 2 },
    text: { color: "black", font: "sans" },
    arrow: { color: "grey", dash: "solid", kind: "curved" },
    draw: { color: "blue" },
  },
};
