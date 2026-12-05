import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Glass (glassmorphism, professional).
 *
 * Cool frosted look: soft blue/violet light blobs behind the canvas, translucent
 * sticky notes and shapes with a thin white rim, frosted blurred toolbars, and
 * soft wide shadows. Colors are slightly cooler and calmer than Classic so the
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
    yellow: { solid: "#c99a06", semi: "#fdecaa", note: "#fff1b0", noteText: "#2a2410" },
    orange: { solid: "#e0701a", semi: "#ffd6b4", note: "#ffd6b3", noteText: "#2d1a0b" },
    red: { solid: "#d6455a", semi: "#ffc8d0", note: "#ffc7cf", noteText: "#2e1016" },
    pink: { solid: "#cf4a9b", semi: "#facde8", note: "#fbcde8", noteText: "#2c1023" },
    violet: { solid: "#6d5ae6", semi: "#dcd4ff", note: "#dcd4ff", noteText: "#1c1540" },
    blue: { solid: "#3a63e0", semi: "#ccdbff", note: "#cbdaff", noteText: "#101c3e" },
    "light-blue": { solid: "#1b93c4", semi: "#c4ecfa", note: "#c4ecfa", noteText: "#0b2531" },
    green: { solid: "#1f9a66", semi: "#c4eed8", note: "#c6eed9", noteText: "#0b2a1c" },
    "light-green": { solid: "#62a92c", semi: "#def4c4", note: "#def4c4", noteText: "#1b2a0c" },
    grey: { solid: "#6b7389", semi: "#e2e6f0", note: "#e3e7f0", noteText: "#1e2230" },
    black: { solid: "#1c2233", semi: "#d6dbe8", note: "#343b52", noteText: "#f3f5fb" },
    white: { solid: "#ffffff", semi: "#ffffff", note: "#ffffff", noteText: "#1c2233" },
  },
  fonts: classic.fonts,
  ink: { text: "#1c2233", labelBg: "rgba(255, 255, 255, 0.85)" },
  sticky: {
    radius: 14,
    shadow: { color: "rgba(40, 52, 100, 0.14)", x: 0, y: 8, blur: 24 },
    glass: { alpha: 0.72, highlight: "rgba(255, 255, 255, 0.75)" },
    border: null,
  },
  geo: {
    radius: 12,
    shadow: { color: "rgba(40, 52, 100, 0.10)", x: 0, y: 6, blur: 18 },
    glass: { alpha: 0.55, highlight: "rgba(255, 255, 255, 0.7)" },
  },
  frame: {
    radius: 18,
    shadow: { color: "rgba(40, 52, 100, 0.08)", x: 0, y: 10, blur: 30 },
    glass: { alpha: 0.4, highlight: "rgba(255, 255, 255, 0.8)" },
    fill: "rgba(255, 255, 255, 0.45)",
    border: "rgba(255, 255, 255, 0.85)",
    label: "#4a5270",
  },
  line: { shadow: { color: "rgba(40, 52, 100, 0.12)", x: 0, y: 2, blur: 6 } },
  canvasUi: { selection: "#5b6cff", handleFill: "rgba(255, 255, 255, 0.95)", snapGuide: "#e2549a" },
  ui: {
    bg: "#eef1f8",
    panel: "rgba(255, 255, 255, 0.58)",
    line: "rgba(255, 255, 255, 0.75)",
    ink: "#1c2233",
    muted: "#5c6480",
    accent: "#5b6cff",
    accentSoft: "rgba(91, 108, 255, 0.14)",
    radius: 16,
    shadow: "inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 1px 2px rgba(28, 34, 51, 0.06), 0 10px 30px rgba(40, 52, 100, 0.14)",
    blur: 18,
    font: "sans",
  },
  defaults: {
    sticky: { color: "violet", font: "sans" },
    geo: { color: "blue", fill: "semi", dash: "solid", font: "sans", strokeWidth: 2 },
    text: { color: "black", font: "sans" },
    arrow: { color: "grey", dash: "solid", kind: "curved" },
    draw: { color: "blue" },
  },
};
