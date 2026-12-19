import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * 3D Rendered: a soft-lit studio. Objects are chunky "clay" tiles: lit from the
 * top (vertical gradient), with a rim-light bevel, an extruded side face and a
 * soft contact shadow. Chrome is raised and glossy.
 *
 * Performance: depth comes from cheap 2D tokens (gradient, bevel, offset side
 * face). Blurred shadows are the only costly part; blur values stay small and the
 * engine skips them when zoomed out.
 */
const SHADOW = "rgba(28, 34, 60, 0.26)";
const RIM_LIGHT = "rgba(255, 255, 255, 0.6)";
const RIM_SHADE = "rgba(20, 24, 40, 0.16)";

export const rendered3d: BoardTheme = {
  ...classic,
  id: "3d",
  name: "3D",
  description: "Lit, beveled objects with depth and soft shadows.",
  mode: "light",
  fonts: {
    ...classic.fonts,
    sans: `ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", "Varela Round", "Segoe UI", system-ui, sans-serif`,
  },
  typography: {
    sticky: { font: "sans", weight: 800, boldWeight: 900, letterSpacing: 0.01, lineHeight: 1.15 },
    geo: { font: "sans", weight: 800, boldWeight: 900, letterSpacing: 0.01, lineHeight: 1.15 },
    text: { font: "sans", weight: 700, boldWeight: 900, letterSpacing: 0.01, lineHeight: 1.2 },
    label: { font: "sans", weight: 700, boldWeight: 800, letterSpacing: 0.01, lineHeight: 1.2 },
  },
  canvas: {
    // Studio backdrop: cool grey with a soft overhead light and a shaded corner.
    background: {
      kind: "blobs",
      color: "#e2e7ef",
      blobs: [
        { x: 0.5, y: 0.25, r: 0.65, color: "rgba(255, 255, 255, 0.75)" },
        { x: 0.95, y: 1, r: 0.55, color: "rgba(140, 155, 190, 0.22)" },
        { x: 0.05, y: 1, r: 0.4, color: "rgba(160, 150, 200, 0.14)" },
      ],
    },
    grid: { kind: "dots", color: "#a9b2c4", size: 24 },
  },
  // Slightly richer "clay" notes so the light gradient reads; solids match classic.
  palette: {
    yellow: { ...classic.palette.yellow, note: "#ffd84d", noteText: "#2b2414" },
    orange: { ...classic.palette.orange, note: "#ffb067", noteText: "#2e1d0e" },
    red: { ...classic.palette.red, note: "#ff958c", noteText: "#2f1212" },
    pink: { ...classic.palette.pink, note: "#ffa3d2", noteText: "#2e1222" },
    violet: { ...classic.palette.violet, note: "#c5adff", noteText: "#1f1433" },
    blue: { ...classic.palette.blue, solid: "#3366e0", note: "#94b5ff", noteText: "#111d36" },
    "light-blue": { ...classic.palette["light-blue"], note: "#84d8f6", noteText: "#0d2630" },
    green: { ...classic.palette.green, note: "#88d8a3", noteText: "#0f2a18" },
    "light-green": { ...classic.palette["light-green"], note: "#c0ea74", noteText: "#1e2a0b" },
    grey: { ...classic.palette.grey, note: "#d5d9e1", noteText: "#202226" },
    black: { ...classic.palette.black, note: "#363b47", noteText: "#f5f5f7" },
    white: { ...classic.palette.white, note: "#fdfdff", noteText: "#1d1f23" },
  },
  ink: { text: "#1b1f2a", labelBg: "#f8f9fc" },
  sticky: {
    radius: 6,
    shadow: { color: SHADOW, x: 2, y: 14, blur: 18 },
    gradient: { lighten: 0.2, darken: 0.08 },
    bevel: { highlight: RIM_LIGHT, shade: RIM_SHADE, width: 1.5 },
    extrude: { depth: 6, darken: 0.25 },
  },
  geo: {
    radius: 10,
    shadow: { color: SHADOW, x: 2, y: 12, blur: 16 },
    gradient: { lighten: 0.25, darken: 0.12 },
    bevel: { highlight: RIM_LIGHT, shade: RIM_SHADE, width: 1.5 },
    extrude: { depth: 8, darken: 0.3 },
  },
  frame: {
    radius: 12,
    shadow: { color: "rgba(28, 34, 60, 0.14)", x: 0, y: 6, blur: 22 },
    gradient: { lighten: 0, darken: 0.04 },
    bevel: { highlight: "rgba(255, 255, 255, 0.9)", shade: "rgba(20, 24, 40, 0.08)", width: 1.5 },
    extrude: { depth: 4, darken: 0.12 },
    fill: "#fbfcfe",
    border: "#cfd5e2",
    label: "#4a5163",
  },
  line: { shadow: { color: "rgba(28, 34, 60, 0.25)", x: 1, y: 3, blur: 3 } },
  canvasUi: { selection: "#4257e0", handleFill: "#ffffff", snapGuide: "#f0620e" },
  hover: { shadow: { color: "rgba(20, 30, 70, 0.35)", x: 0, y: 12, blur: 26 }, fadeMs: 100 },
  ui: {
    bg: "#e2e7ef",
    panel: "#f8f9fc",
    line: "#d6dbe5",
    ink: "#1b1f2a",
    muted: "#5f6678",
    accent: "#4257e0",
    accentSoft: "#e3e7fd",
    error: "#c92a2a",
    warn: "#8a5a00",
    radius: 16,
    // Raised panel: top rim light, bottom rim shade, contact + ambient shadow.
    shadow:
      "inset 0 1px 0 rgba(255, 255, 255, 0.95), inset 0 -1px 0 rgba(30, 40, 70, 0.08), " +
      "0 2px 4px rgba(30, 40, 70, 0.08), 0 14px 28px -6px rgba(30, 40, 70, 0.24)",
    blur: 0,
    font: "sans",
  },
  defaults: {
    node: "geo",
    sticky: { color: "yellow", font: "sans" },
    // Solid fills show the depth best; the bevel replaces the border.
    geo: { color: "blue", fill: "solid", fillColor: "light-blue", dash: "solid", font: "sans", strokeWidth: 0, geo: "rounded" },
    text: { color: "black", font: "sans" },
    arrow: { color: "grey", dash: "solid", kind: "curved" },
    draw: { color: "blue" },
  },
};
