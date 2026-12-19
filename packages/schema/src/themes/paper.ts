import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Paper: a diagram drawn with marker on ruled school paper. Off-white sheet with
 * blue-grey rules every 28px and a pink margin, hand-drawn (rough.js) ink
 * outlines, flat bright fills, hard offset "sticker" shadows, handwriting fonts
 * (Patrick Hand body, Caveat headings; self-hosted, OFL).
 */
const INK = "#161616";
const HARD = { color: INK, x: 4, y: 4, blur: 0 };

export const paper: BoardTheme = {
  id: "paper",
  name: "Paper",
  description: "Hand-drawn ink on ruled notebook paper.",
  mode: "light",
  canvas: {
    background: { kind: "solid", color: "#fbf9f1" },
    grid: { kind: "ruled", color: "rgba(96, 125, 160, 0.26)", size: 28, margin: { x: 72, color: "rgba(232, 67, 90, 0.5)" } },
  },
  palette: {
    yellow: { solid: "#f5d547", semi: "#fdf1b8", note: "#f5d547", noteText: INK },
    orange: { solid: "#f07a1f", semi: "#fde0c7", note: "#ff9f43", noteText: INK },
    red: { solid: "#e8435a", semi: "#fbd3d9", note: "#e8435a", noteText: "#ffffff", solidText: "#ffffff" },
    pink: { solid: "#e84f9c", semi: "#fbd7ea", note: "#ff8cc6", noteText: INK },
    violet: { solid: "#8b5cf6", semi: "#e6dcfd", note: "#a98bfa", noteText: INK, solidText: "#ffffff" },
    blue: { solid: "#3b82f6", semi: "#d6e5fd", note: "#3b82f6", noteText: "#ffffff", solidText: "#ffffff" },
    "light-blue": { solid: "#22b5e0", semi: "#d0f0fa", note: "#6fd3f2", noteText: INK },
    green: { solid: "#6acf6a", semi: "#d6f2d6", note: "#6acf6a", noteText: INK },
    "light-green": { solid: "#93c83a", semi: "#e9f5d2", note: "#bde66a", noteText: INK },
    grey: { solid: "#7d7a72", semi: "#ebe8df", note: "#d9d5ca", noteText: INK },
    black: { solid: INK, semi: "#e3e1db", note: "#2b2b2b", noteText: "#fbf9f1", solidText: "#ffffff" },
    white: { solid: "#ffffff", semi: "#ffffff", note: "#ffffff", noteText: INK },
  },
  fonts: {
    ...classic.fonts,
    sans: `"Patrick Hand", "Comic Sans MS", "Chalkboard SE", "Segoe Print", cursive`,
    hand: `Caveat, "Segoe Print", "Bradley Hand", "Chalkboard SE", cursive`,
  },
  typography: {
    sticky: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.2 },
    geo: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.2 },
    text: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.25 },
    label: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.2 },
  },
  ink: { text: INK, labelBg: "#fbf9f1", outline: INK },
  sticky: { radius: 10, shadow: HARD, border: INK, borderWidth: 2.5 },
  geo: { radius: 12, shadow: HARD },
  frame: {
    fill: "#fffdf6",
    border: INK,
    borderWidth: 2.5,
    label: INK,
    radius: 12,
    shadow: { color: INK, x: 5, y: 5, blur: 0 },
    title: { font: "hand", weight: 700, underline: true, scale: 1.8 },
  },
  line: { shadow: null, faintDash: 0.45 },
  rough: { roughness: 0.45, bowing: 0.25 },
  canvasUi: { selection: "#3b82f6", handleFill: "#ffffff", snapGuide: "#e8435a" },
  ui: {
    bg: "#fbf9f1",
    panel: "#fffdf6",
    line: INK,
    ink: INK,
    muted: "#5c5a55",
    accent: INK,
    accentSoft: "#ffe45c",
    error: "#c92a2a",
    warn: "#8a5a00",
    radius: 10,
    shadow: `3px 3px 0 ${INK}`,
    blur: 0,
    font: "sans",
  },
  defaults: {
    sticky: { color: "yellow" },
    geo: { color: "black", fill: "solid", fillColor: "blue", dash: "solid", strokeWidth: 3 },
    text: { color: "black" },
    arrow: { color: "black", dash: "solid", kind: "curved" },
    draw: { color: "black" },
  },
};
