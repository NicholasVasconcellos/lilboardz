import type { BoardTheme } from "../theme";

const SANS = `"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif`;

/** The original look. Other themes can spread this and override what they change. */
export const classic: BoardTheme = {
  id: "classic",
  name: "Classic",
  description: "Warm paper canvas, flat sticky notes, crisp lines.",
  mode: "light",
  canvas: {
    background: { kind: "solid", color: "#f6f5f1" },
    grid: { kind: "dots", color: "#c2beb3", size: 24 },
  },
  palette: {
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
  },
  fonts: {
    sans: SANS,
    serif: `Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif`,
    mono: `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`,
    hand: `"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive`,
  },
  typography: {
    sticky: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.3 },
    geo: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.3 },
    text: { font: "sans", weight: 400, boldWeight: 700, letterSpacing: 0, lineHeight: 1.3 },
    label: { font: "sans", weight: 500, boldWeight: 700, letterSpacing: 0, lineHeight: 1.3 },
  },
  ink: { text: "#1d1f23", labelBg: "#ffffff" },
  sticky: { radius: 0, shadow: { color: "rgba(40, 32, 10, 0.10)", x: 2, y: 5, blur: 0 } },
  geo: {},
  frame: { fill: "#ffffff", border: "#c9c6bd", label: "#5c5f66" },
  line: {},
  canvasUi: { selection: "#3b5bdb", handleFill: "#ffffff", snapGuide: "#e8590c" },
  ui: {
    bg: "#f6f5f1", panel: "#ffffff", line: "#e3e0d8", ink: "#1d1f23", muted: "#6b6e75",
    accent: "#3b5bdb", accentSoft: "#e7ecfc", error: "#c92a2a", warn: "#8a5a00", radius: 12,
    shadow: "0 1px 2px rgba(29, 31, 35, 0.06), 0 6px 20px rgba(29, 31, 35, 0.08)", blur: 0, font: "sans",
  },
  defaults: {
    sticky: { color: "yellow", font: "sans" },
    geo: { color: "black", fill: "white", dash: "solid", font: "sans" },
    text: { color: "black", font: "sans" },
    arrow: { color: "black", dash: "solid", kind: "straight" },
    draw: { color: "black" },
  },
};
