import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Amorphous Artistic: a sunlit studio wall. Warm cream canvas washed with soft
 * paint blooms, painterly palette (terracotta, ochre, sage, plum), hand-made
 * wobbly edges, pillowy rounded objects, curved arrows, serif/hand type.
 * Spec: /mnt/project-files/themes/theme-specs.md (section "Amorphous").
 */
export const amorphous: BoardTheme = {
  id: "amorphous",
  name: "Amorphous",
  description: "Organic blob shapes, painterly colors, hand-made edges.",
  mode: "light",
  canvas: {
    background: {
      kind: "blobs",
      color: "#fbf4ea",
      blobs: [
        { x: 0.08, y: 0.12, r: 0.42, color: "rgba(255, 176, 140, 0.55)" },
        { x: 0.88, y: 0.18, r: 0.38, color: "rgba(190, 160, 240, 0.50)" },
        { x: 0.72, y: 0.92, r: 0.46, color: "rgba(150, 212, 186, 0.50)" },
        { x: 0.18, y: 0.86, r: 0.34, color: "rgba(255, 208, 130, 0.48)" },
        { x: 0.50, y: 0.48, r: 0.30, color: "rgba(255, 196, 214, 0.22)" },
      ],
    },
    grid: { kind: "dots", color: "rgba(120, 92, 70, 0.16)", size: 32 },
  },
  palette: {
    yellow: { solid: "#c98a12", semi: "#fbecc4", note: "#ffd98a", noteText: "#3a2a0c" },
    orange: { solid: "#d0612f", semi: "#fbdccb", note: "#ffb994", noteText: "#3a1a0c" },
    red: { solid: "#c23b3f", semi: "#f8d4d0", note: "#ff9e97", noteText: "#3a1012" },
    pink: { solid: "#c4467c", semi: "#f9d7e6", note: "#ffb3d1", noteText: "#3a1226" },
    violet: { solid: "#7b4bb7", semi: "#eadcf8", note: "#d4bbf5", noteText: "#251438" },
    blue: { solid: "#3559b5", semi: "#d9e2f7", note: "#a8bff2", noteText: "#111c3a" },
    "light-blue": { solid: "#2a8fa8", semi: "#d3eef3", note: "#9fdbe6", noteText: "#0c2a32" },
    green: { solid: "#3f8458", semi: "#d6ecd9", note: "#a6d8b4", noteText: "#10291a" },
    "light-green": { solid: "#7a9c2a", semi: "#e8f2cf", note: "#cfe797", noteText: "#232c0c" },
    grey: { solid: "#857a70", semi: "#ece6df", note: "#ddd4ca", noteText: "#2a241f" },
    black: { solid: "#2e2430", semi: "#e6e0e3", note: "#4a3d4c", noteText: "#fbf4ea" },
    white: { solid: "#fffaf3", semi: "#fffaf3", note: "#fffaf3", noteText: "#2e2430" },
  },
  fonts: {
    ...classic.fonts,
    serif: `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`,
    hand: `"Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive`,
  },
  typography: {
    sticky: { font: "hand", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.2 },
    geo: { font: "serif", weight: 400, boldWeight: 700, letterSpacing: 0.005, lineHeight: 1.35 },
    text: { font: "serif", weight: 400, boldWeight: 700, letterSpacing: 0.005, lineHeight: 1.35 },
    label: { font: "serif", weight: 500, boldWeight: 700, letterSpacing: 0.005, lineHeight: 1.3 },
  },
  ink: { text: "#2e2430", labelBg: "rgba(251, 244, 234, 0.85)" },
  sticky: {
    radius: 28,
    wobble: 5,
    shadow: { color: "rgba(150, 80, 60, 0.18)", x: 0, y: 10, blur: 22 },
    gradient: { lighten: 0.10, darken: 0.06 },
  },
  geo: {
    radius: 22,
    wobble: 4,
    shadow: { color: "rgba(120, 70, 90, 0.12)", x: 0, y: 6, blur: 16 },
  },
  frame: {
    fill: "rgba(255, 250, 243, 0.72)",
    border: "#d9c3b0",
    label: "#7a5a4a",
    radius: 36,
    wobble: 3,
    shadow: { color: "rgba(150, 100, 80, 0.10)", x: 0, y: 8, blur: 28 },
  },
  line: { shadow: { color: "rgba(120, 70, 90, 0.14)", x: 0, y: 3, blur: 6 } },
  canvasUi: { selection: "#b0467a", handleFill: "#fffaf3", snapGuide: "#d0612f" },
  hover: { ring: { color: "rgba(176, 70, 122, 0.5)", width: 1.5 }, shadow: { color: "rgba(176, 70, 122, 0.28)", x: 0, y: 8, blur: 22 }, fadeMs: 140 },
  ui: {
    bg: "#fbf4ea",
    panel: "rgba(255, 250, 243, 0.86)",
    line: "#ecdccd",
    ink: "#2e2430",
    muted: "#8a7468",
    accent: "#b0467a",
    accentSoft: "#f8dce9",
    error: "#b42318",
    warn: "#85540a",
    radius: 22,
    shadow: "0 2px 6px rgba(150, 80, 60, 0.08), 0 12px 32px rgba(150, 80, 60, 0.14)",
    blur: 12,
    font: "serif",
  },
  defaults: {
    node: "sticky",
    sticky: { color: "orange", font: "hand" },
    geo: { color: "violet", fill: "semi", dash: "solid", font: "serif" },
    text: { color: "black", font: "serif" },
    arrow: { color: "pink", dash: "solid", kind: "curved" },
    draw: { color: "violet" },
  },
};
