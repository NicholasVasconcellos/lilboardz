/**
 * Board themes: one token set that restyles the whole board.
 *
 * A board's theme id is stored in the doc's META_MAP under `theme` (synced to
 * peers). Records keep named colors (`"yellow"`), so a theme remaps every
 * object at render time without rewriting records. `defaults` are the
 * schema-level props new objects get, and what "apply to all objects" writes.
 *
 * `hover` is drawn on the overlay canvas only (pointer feedback, never exported).
 * `defaults.node` / `defaults.geo.geo` say what a "new node" is on the theme
 * (double-click, the tool a board opens with, agents' `type: 'node'`).
 *
 * Add a theme: create `themes/<id>.ts` exporting a `BoardTheme`, then list it
 * in `themes/index.ts`. All colors are CSS color strings (`#rrggbb`,
 * `rgba(...)`). Lengths are page px unless noted.
 */
import { z } from "zod";
import type { COLORS, FONTS } from "./index";

type ColorName = (typeof COLORS)[number];
type FontName = (typeof FONTS)[number];
type DashName = "solid" | "dashed" | "dotted" | "dashdot";

/** Theme ids as stored in board meta. Unknown ids fall back to the default theme. */
export const ThemeId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
export const THEME_META_KEY = "theme";

export interface Swatch {
  /** Strokes, text and solid fills. */
  solid: string;
  /** Light ("semi") fill. */
  semi: string;
  /** Sticky note paper. */
  note: string;
  /** Text on the sticky note. */
  noteText: string;
  /** Text on a solid fill of this color (default: whichever of dark/white contrasts more). */
  solidText?: string;
}

/** Drop shadow. x/y/blur in page px (scaled with zoom). Skipped when zoomed far out. */
export interface ShadowToken { color: string; x: number; y: number; blur: number }

/** Canvas background paint (screen space). */
export type BackgroundToken =
  | { kind: "solid"; color: string }
  /** Linear gradient across the viewport; angle in degrees (0 = left to right, 90 = top to bottom). */
  | { kind: "linear"; angle: number; stops: [offset: number, color: string][] }
  /** Base color plus soft radial blobs; x/y/r are fractions of the viewport (r of its larger side). */
  | { kind: "blobs"; color: string; blobs: { x: number; y: number; r: number; color: string }[] };

export interface GridToken {
  /** "ruled": horizontal lines only, like notebook paper. */
  kind: "dots" | "lines" | "ruled" | "none";
  color: string;
  /** Base cell size in page px (default 24). */
  size?: number;
  /** Vertical margin line at a fixed screen x (CSS px), like a notebook's. Hidden with the grid. */
  margin?: { x: number; color: string };
}

/** Hand-drawn (rough.js) outlines and arrow shafts. Fills stay clean. */
export interface RoughToken {
  /** 0 = straight; ~0.5 = neat hand-drawn; 1+ = sketchy. */
  roughness: number;
  /** How much lines bow out (0 = none). */
  bowing: number;
}

/**
 * How filled objects (stickies, filled shapes, frames) are painted. All fields
 * optional; omit for flat paint.
 */
export interface SurfaceToken {
  /** Corner radius in page px (rectangles, stickies, frames). */
  radius?: number;
  shadow?: ShadowToken | null;
  /** Vertical gradient: top lightened, bottom darkened by these amounts (0..1). */
  gradient?: { lighten: number; darken: number } | null;
  /** Rim light: highlight on top/left edges, shade on bottom/right. width in page px. */
  bevel?: { highlight: string; shade: string; width: number } | null;
  /** Pseudo-3D back face offset down-right by `depth` page px, `darken` (0..1) of the fill. */
  extrude?: { depth: number; darken: number } | null;
  /**
   * Frosted glass: whatever is already painted behind the surface is blurred
   * (`blur`, page px; skipped when zoomed far out), then tinted with the fill at
   * `alpha` (0..1), lit by a top sheen (`sheen`, 0..1 white) and a bright inner
   * rim (`highlight`). Shadows are cast outside the surface only.
   * "Solid" geo fills stay opaque (no frost).
   */
  glass?: { alpha: number; highlight: string; blur?: number; sheen?: number } | null;
  /** Organic, hand-made outline: wobble amplitude in page px (0 = crisp). Seeded per shape. */
  wobble?: number;
  /** Override border color for the surface (null = no border). Omit to keep the object's own. */
  border?: string | null;
  /** Border width in page px for stickies and frames (omit: a hairline). */
  borderWidth?: number;
}

/** Frame names styled as headings (font slot, weight, underline, size multiplier). */
export interface FrameTitleToken {
  font: FontName;
  weight: number;
  underline?: boolean;
  /** Multiplier on the default frame label size (default 1). */
  scale?: number;
}

/** How a hovered object is marked (drawn on the overlay only; never exported). */
export interface HoverToken {
  /** Outline along the drawn edge. Omit = canvasUi.selection at half strength, 1.5px. null = none. width in screen px. */
  ring?: { color: string; width: number } | null;
  /** Soft halo outside the surface. blur in page px. Stickies and shapes only. */
  glow?: { color: string; blur: number } | null;
  /** Extra drop shadow outside the surface (page px): reads as raised. Stickies and shapes only. */
  shadow?: ShadowToken | null;
  /** Fade-in in ms (0 = instant, max 200). Ignored under reduced motion. */
  fadeMs?: number;
}

/** App chrome (toolbars, panels, menus). Applied as CSS custom properties on :root. */
export interface UiToken {
  bg: string;          // --ob-bg (page behind the canvas)
  panel: string;       // --ob-panel (islands, menus, popovers)
  line: string;        // --ob-line (borders, separators)
  ink: string;         // --ob-ink (text, icons)
  muted: string;       // --ob-muted (secondary text)
  accent: string;      // --ob-accent (active tool, focus, selection)
  accentSoft: string;  // --ob-accent-soft (active button bg)
  error: string;       // --ob-error (error text on panels)
  warn: string;        // --ob-warn (warning text on panels)
  radius: number;      // --ob-radius in CSS px
  shadow: string;      // --ob-shadow (CSS box-shadow value)
  /** Backdrop blur behind panels in CSS px (0 = none). --ob-blur */
  blur: number;
  font: FontName;      // --ob-font (from `fonts`)
}

/**
 * How text looks in one place on the board. Objects without their own `font`
 * use `font` from here, so switching theme restyles them.
 */
export interface TypeToken {
  font: FontName;
  /** CSS font-weight for regular text (100..900). */
  weight: number;
  /** Weight when the object is bold. */
  boldWeight: number;
  /** Tracking in em (keep within ±0.03 so the editor textarea matches the canvas). */
  letterSpacing: number;
  /** Line height as a multiple of the font size. */
  lineHeight: number;
}

/** Text settings per place: sticky notes, shapes, text boxes, and labels (frame names, arrow labels). */
export type Typography = Record<"sticky" | "geo" | "text" | "label", TypeToken>;

/** Props new objects get, and that "apply to all objects" writes. Only listed keys change. */
export interface ThemeDefaults {
  /** What a new node is: double-click, the tool a board opens with, agents' `type:'node'`. Omit to keep the app's built-in behaviour. */
  node?: "sticky" | "geo";
  sticky: { color: ColorName; font?: FontName };
  geo: { color: ColorName; fill: "none" | "semi" | "solid" | "white"; fillColor?: ColorName; dash: DashName; font?: FontName; strokeWidth?: number;
    /** Shape kind the Shape tool starts on, and the kind of a geo node. Built-in ids only. Omit = rectangle. */
    geo?: string };
  text: { color: ColorName; font?: FontName };
  arrow: { color: ColorName; dash: DashName; kind: "straight" | "elbow" | "curved" };
  draw: { color: ColorName };
}

export interface BoardTheme {
  id: string;
  name: string;
  /** One line for the picker. */
  description: string;
  /** Light or dark: picks readable fallbacks (e.g. text on clear shapes). */
  mode: "light" | "dark";
  canvas: { background: BackgroundToken; grid: GridToken };
  /** Every named color. Keep all 12 keys. */
  palette: Record<ColorName, Swatch>;
  /**
   * CSS font stacks per font slot. System fonts, or webfonts self-hosted under
   * apps/web (CSP allows font-src 'self' only) with @font-face in the theme's CSS.
   */
  fonts: Record<FontName, string>;
  /** Font slot, weight, tracking and line height per kind of text. */
  typography: Typography;
  ink: {
    /** Default text on clear/semi shapes and frame contents. */
    text: string;
    /** Background behind arrow labels. */
    labelBg: string;
    /** Outline for objects whose color blends into the canvas (e.g. "white" stickies/strokes). Default: frame.border. */
    outline?: string;
  };
  sticky: SurfaceToken;
  geo: SurfaceToken;
  frame: SurfaceToken & { fill: string; border: string; label: string; title?: FrameTitleToken };
  /** Arrows and freehand. `faintDash`: alpha (0..1) for "dashed" strokes (arrows and shape borders). */
  line: { shadow?: ShadowToken | null; faintDash?: number };
  /** Hand-drawn outlines and arrows (omit for clean vector lines). */
  rough?: RoughToken;
  /** On-canvas UI: selection, handles, snap guides. */
  canvasUi: { selection: string; handleFill: string; snapGuide: string };
  /** Hover feedback for objects under the pointer. Omit = thin selection-colour ring. */
  hover?: HoverToken;
  ui: UiToken;
  defaults: ThemeDefaults;
}

const color = z.string().min(1).max(80);
const shadow = z.object({ color, x: z.number(), y: z.number(), blur: z.number().min(0) });
const surface = z.object({
  radius: z.number().min(0).optional(),
  shadow: shadow.nullable().optional(),
  gradient: z.object({ lighten: z.number().min(0).max(1), darken: z.number().min(0).max(1) }).nullable().optional(),
  bevel: z.object({ highlight: color, shade: color, width: z.number().min(0) }).nullable().optional(),
  extrude: z.object({ depth: z.number().min(0), darken: z.number().min(0).max(1) }).nullable().optional(),
  glass: z.object({
    alpha: z.number().min(0).max(1),
    highlight: color,
    blur: z.number().min(0).max(64).optional(),
    sheen: z.number().min(0).max(1).optional(),
  }).nullable().optional(),
  wobble: z.number().min(0).optional(),
  border: color.nullable().optional(),
  borderWidth: z.number().min(0).max(20).optional(),
});
const fontSlot = z.enum(["sans", "serif", "mono", "hand"]);
const dash = z.enum(["solid", "dashed", "dotted", "dashdot"]);
const typeToken = z.object({
  font: z.enum(["sans", "serif", "mono", "hand"]),
  weight: z.number().int().min(100).max(900),
  boldWeight: z.number().int().min(100).max(900),
  letterSpacing: z.number().min(-0.03).max(0.03),
  lineHeight: z.number().min(1).max(2),
});
const swatch = z.object({ solid: color, semi: color, note: color, noteText: color, solidText: color.optional() });

/** Runtime check for theme files (used in tests). */
export const BoardThemeSchema = z.object({
  id: ThemeId,
  name: z.string().min(1).max(40),
  description: z.string().max(200),
  mode: z.enum(["light", "dark"]),
  canvas: z.object({
    background: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("solid"), color }),
      z.object({ kind: z.literal("linear"), angle: z.number(), stops: z.array(z.tuple([z.number().min(0).max(1), color])).min(2) }),
      z.object({ kind: z.literal("blobs"), color, blobs: z.array(z.object({ x: z.number(), y: z.number(), r: z.number().positive(), color })).max(12) }),
    ]),
    grid: z.object({
      kind: z.enum(["dots", "lines", "ruled", "none"]),
      color,
      size: z.number().positive().optional(),
      margin: z.object({ x: z.number().min(0).max(400), color }).optional(),
    }),
  }),
  palette: z.object({
    yellow: swatch, orange: swatch, red: swatch, pink: swatch, violet: swatch, blue: swatch,
    "light-blue": swatch, green: swatch, "light-green": swatch, grey: swatch, black: swatch, white: swatch,
  }),
  fonts: z.object({ sans: z.string(), serif: z.string(), mono: z.string(), hand: z.string() }),
  typography: z.object({ sticky: typeToken, geo: typeToken, text: typeToken, label: typeToken }),
  ink: z.object({ text: color, labelBg: color, outline: color.optional() }),
  sticky: surface,
  geo: surface,
  frame: surface.extend({
    fill: color, border: color, label: color,
    title: z.object({ font: fontSlot, weight: z.number().int().min(100).max(900), underline: z.boolean().optional(), scale: z.number().min(0.5).max(3).optional() }).optional(),
  }),
  line: z.object({ shadow: shadow.nullable().optional(), faintDash: z.number().min(0).max(1).optional() }),
  rough: z.object({ roughness: z.number().min(0).max(3), bowing: z.number().min(0).max(5) }).optional(),
  canvasUi: z.object({ selection: color, handleFill: color, snapGuide: color }),
  hover: z.object({
    ring: z.object({ color, width: z.number().min(0).max(6) }).nullable().optional(),
    glow: z.object({ color, blur: z.number().min(0).max(40) }).nullable().optional(),
    shadow: shadow.nullable().optional(),
    fadeMs: z.number().min(0).max(200).optional(),
  }).optional(),
  ui: z.object({
    bg: color, panel: color, line: color, ink: color, muted: color, accent: color, accentSoft: color, error: color, warn: color,
    radius: z.number().min(0), shadow: z.string().max(300), blur: z.number().min(0), font: z.enum(["sans", "serif", "mono", "hand"]),
  }),
  defaults: z.object({
    node: z.enum(["sticky", "geo"]).optional(),
    sticky: z.object({ color: z.string(), font: z.string().optional() }),
    geo: z.object({ color: z.string(), fill: z.enum(["none", "semi", "solid", "white"]), fillColor: z.string().optional(), dash, font: z.string().optional(), strokeWidth: z.number().optional(), geo: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/).optional() }),
    text: z.object({ color: z.string(), font: z.string().optional() }),
    arrow: z.object({ color: z.string(), dash, kind: z.enum(["straight", "elbow", "curved"]) }),
    draw: z.object({ color: z.string() }),
  }),
});
