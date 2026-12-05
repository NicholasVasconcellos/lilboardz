import type { BoardTheme, ThemeDefaults } from "../theme";
import { classic } from "./classic";
import { glass } from "./glass";
import { dark } from "./dark";
import { amorphous } from "./amorphous";
import { rendered3d } from "./3d";

export { classic };

/** The theme library, in picker order. */
export const THEMES: readonly BoardTheme[] = [classic, glass, dark, amorphous, rendered3d];
export const DEFAULT_THEME_ID = "classic";

/** Theme by id; unknown or missing ids give the default theme. */
export function getTheme(id: unknown): BoardTheme {
  return (typeof id === "string" && THEMES.find((t) => t.id === id)) || classic;
}

export function isThemeId(id: unknown): id is string {
  return typeof id === "string" && THEMES.some((t) => t.id === id);
}

type Restylable = "sticky" | "geo" | "text" | "arrow" | "draw";
const KEYS: Record<Restylable, readonly string[]> = {
  sticky: ["color", "font"],
  geo: ["color", "fill", "fillColor", "dash", "font", "strokeWidth"],
  text: ["color", "font"],
  arrow: ["color", "dash", "kind"],
  draw: ["color"],
};
const COLOR_KEYS = new Set(["color", "fillColor"]);

export interface ThemePatchOptions {
  /** Also reset colors to the theme's default colors (default false: keep each object's color). */
  colors?: boolean;
}

/**
 * Props patch that restyles one shape to a theme's defaults ("apply to all
 * objects"). Returns null when nothing changes. Clears per-shape text color
 * overrides when colors are reset. Frames have no styleable props.
 */
export function themePatch(
  shape: { type: string; props: Record<string, unknown> },
  theme: BoardTheme,
  opts: ThemePatchOptions = {},
): Record<string, unknown> | null {
  if (!(shape.type in KEYS)) return null;
  const type = shape.type as Restylable;
  const d = theme.defaults[type] as ThemeDefaults[Restylable] & Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const k of KEYS[type]) {
    if (!opts.colors && COLOR_KEYS.has(k)) continue;
    if (!(k in shape.props) && !(k in d)) continue;
    if (k === "strokeWidth" && !(k in d)) continue; // keep custom widths unless the theme sets one
    const v = d[k];
    if (shape.props[k] !== v) patch[k] = v;
  }
  if (opts.colors && "textColor" in shape.props) patch.textColor = undefined;
  // Text styling (font) only applies to text-bearing shapes.
  for (const k of Object.keys(patch)) if (patch[k] === undefined && !(k in shape.props)) delete patch[k];
  return Object.keys(patch).length ? patch : null;
}
