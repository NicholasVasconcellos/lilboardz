/**
 * Default styles for new objects, layered: built-in < theme < board < user (device).
 *
 * Stored per device (localStorage, web app) and per board (META_MAP key `styleDefaults`,
 * shared with every peer and the MCP server). Every field is optional; a missing field
 * falls through to the layer below. Read untrusted values only through parseStyleDefaults.
 */
import { z } from "zod";
import type { BoardTheme } from "./theme";
import type { ColorValue, FONTS } from "./index";
// Value imports from ./index are only read inside functions: index.ts re-exports this file,
// so touching them at module top level would hit the temporal dead zone.
import * as S from "./index";

type ColorName = ColorValue;
type FontName = (typeof FONTS)[number];
type SizeName = "s" | "m" | "l" | "xl";
type AlignName = "start" | "middle" | "end";
type FillName = "none" | "semi" | "solid" | "white";
type DashName = "solid" | "dashed" | "dotted" | "dashdot";
type KindName = "straight" | "elbow" | "curved";
type HeadName = "none" | "arrow" | "dot";

export const STYLE_DEFAULTS_META_KEY = "styleDefaults";
export const STYLE_TYPES = ["sticky", "geo", "text", "arrow", "draw"] as const;
export type StyleType = (typeof STYLE_TYPES)[number];

export interface StickyDefaults { color?: ColorName; size?: SizeName; align?: AlignName; w?: number; h?: number; font?: FontName; fontSize?: number; textColor?: ColorName }
export interface GeoDefaults {
  geo?: string; color?: ColorName; fill?: FillName; fillColor?: ColorName; dash?: DashName; strokeWidth?: number;
  size?: SizeName; align?: AlignName; w?: number; h?: number; font?: FontName; fontSize?: number; textColor?: ColorName;
}
export interface TextDefaults { color?: ColorName; size?: SizeName; align?: AlignName; font?: FontName; fontSize?: number }
export interface ArrowDefaults { color?: ColorName; dash?: DashName; size?: SizeName; kind?: KindName; arrowheadStart?: HeadName; arrowheadEnd?: HeadName }
export interface DrawDefaults { color?: ColorName; size?: SizeName }

/** Every field optional. */
export interface StyleDefaults {
  sticky?: StickyDefaults;
  geo?: GeoDefaults;
  text?: TextDefaults;
  arrow?: ArrowDefaults;
  draw?: DrawDefaults;
}

/** Defaults with the always-present keys filled. */
export interface ResolvedStyleDefaults {
  sticky: StickyDefaults & Required<Pick<StickyDefaults, "color" | "size" | "align" | "w" | "h">>;
  geo: GeoDefaults & Required<Pick<GeoDefaults, "geo" | "color" | "fill" | "dash" | "size" | "align">>;
  text: TextDefaults & Required<Pick<TextDefaults, "color" | "size" | "align">>;
  arrow: Required<ArrowDefaults>;
  draw: Required<DrawDefaults>;
}

export const BUILTIN_STYLE_DEFAULTS: ResolvedStyleDefaults = {
  sticky: { color: "yellow", size: "m", align: "middle", w: 200, h: 200 },
  geo: { geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle" },
  text: { color: "black", size: "m", align: "start" },
  arrow: { color: "black", dash: "solid", size: "m", kind: "straight", arrowheadStart: "none", arrowheadEnd: "arrow" },
  draw: { color: "black", size: "m" },
};

/** Keys allowed per type. */
export const STYLE_DEFAULT_KEYS: Record<StyleType, readonly string[]> = {
  sticky: ["color", "size", "align", "w", "h", "font", "fontSize", "textColor"],
  geo: ["geo", "color", "fill", "fillColor", "dash", "strokeWidth", "size", "align", "w", "h", "font", "fontSize", "textColor"],
  text: ["color", "size", "align", "font", "fontSize"],
  arrow: ["color", "dash", "size", "kind", "arrowheadStart", "arrowheadEnd"],
  draw: ["color", "size"],
};

/** Smallest / largest default box side. */
export const DEFAULT_BOX_MIN = 20;
export const DEFAULT_BOX_MAX = 4000;

let fieldCache: Record<string, z.ZodType> | null = null;
/** Validator per field name (built on first use; see the import note above). */
function fields(): Record<string, z.ZodType> {
  if (fieldCache) return fieldCache;
  const box = z.number().finite().min(DEFAULT_BOX_MIN).max(DEFAULT_BOX_MAX);
  fieldCache = {
    color: S.Color, textColor: S.Color, fillColor: S.Color,
    size: S.Size, align: S.Align, fill: S.Fill, dash: S.Dash, font: S.Font,
    geo: S.Geo, kind: S.ArrowKind, arrowheadStart: S.Arrowhead, arrowheadEnd: S.Arrowhead,
    w: box, h: box,
    fontSize: z.number().finite().min(4).max(400),
    strokeWidth: z.number().finite().min(0).max(40),
  };
  return fieldCache;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Lenient read of untrusted data (remote meta, localStorage). Unknown types and keys and
 * bad values are dropped one field at a time. Never throws. Empty types are left out.
 */
export function parseStyleDefaults(v: unknown): StyleDefaults {
  const out: Record<string, Record<string, unknown>> = {};
  if (!isObj(v)) return out;
  const f = fields();
  for (const type of STYLE_TYPES) {
    if (!own(v, type)) continue;
    const src = v[type];
    if (!isObj(src)) continue;
    const t: Record<string, unknown> = {};
    for (const k of STYLE_DEFAULT_KEYS[type]) {
      if (!own(src, k)) continue;
      const r = f[k]!.safeParse(src[k]);
      if (r.success) t[k] = r.data;
    }
    if (Object.keys(t).length) out[type] = t;
  }
  return out as StyleDefaults;
}

let inputCache: z.ZodType | null = null;
/** Strict schema for caller input: unknown keys rejected; null clears (a key, a type, or everything). */
export function StyleDefaultsInput(): z.ZodType {
  if (inputCache) return inputCache;
  const f = fields();
  const shape: Record<string, z.ZodType> = {};
  for (const type of STYLE_TYPES) {
    const keys: Record<string, z.ZodType> = {};
    for (const k of STYLE_DEFAULT_KEYS[type]) keys[k] = f[k]!.nullable().optional();
    shape[type] = z.strictObject(keys).nullable().optional();
  }
  inputCache = z.strictObject(shape).nullable();
  return inputCache;
}

/**
 * Later layers win, per type and per key. Missing layers and undefined values are skipped. Returns a new object.
 * A geo size belongs to its layer's kind: a layer that sets another kind drops the size from layers below.
 */
export function mergeStyleDefaults(...layers: Array<StyleDefaults | null | undefined>): StyleDefaults {
  const out: Record<string, Record<string, unknown>> = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const type of STYLE_TYPES) {
      const src = layer[type] as Record<string, unknown> | undefined;
      if (!src) continue;
      const below = out[type];
      if (type === "geo" && below && src.geo !== undefined && src.geo !== (below.geo ?? "rectangle")) {
        delete below.w;
        delete below.h;
      }
      for (const [k, val] of Object.entries(src)) {
        if (val === undefined) continue;
        (out[type] ??= {})[k] = val;
      }
    }
  }
  return out as StyleDefaults;
}

/**
 * Partial update. patch null clears all; patch[type] null clears that type; patch[type][key]
 * null clears that key; any other value sets it. Throws a ZodError on invalid input.
 */
export function patchStyleDefaults(current: StyleDefaults, patch: unknown): StyleDefaults {
  const p = StyleDefaultsInput().parse(patch) as Record<string, Record<string, unknown> | null | undefined> | null;
  if (p === null) return {};
  const out: Record<string, Record<string, unknown>> = {};
  for (const type of STYLE_TYPES) {
    const cur = { ...((current as Record<string, Record<string, unknown> | undefined>)[type] ?? {}) };
    if (own(p, type)) {
      const t = p[type];
      if (t === null) { continue; }
      if (t) for (const [k, val] of Object.entries(t)) {
        if (val === null) delete cur[k];
        else if (val !== undefined) cur[k] = val;
      }
    }
    if (Object.keys(cur).length) out[type] = cur;
  }
  return out as StyleDefaults;
}

/** A theme's defaults as a layer. Drops `font`: text without a font follows the theme's typography. */
export function themeStyleDefaults(theme: BoardTheme): StyleDefaults {
  const out: Record<string, Record<string, unknown>> = {};
  for (const type of STYLE_TYPES) {
    const src = theme.defaults[type] as Record<string, unknown> | undefined;
    if (!src) continue;
    const t: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(src)) if (k !== "font" && val !== undefined) t[k] = val;
    if (Object.keys(t).length) out[type] = t;
  }
  return out as StyleDefaults;
}

/** builtIn < theme < board < user. */
export function resolveStyleDefaults(theme: BoardTheme, board?: StyleDefaults | null, user?: StyleDefaults | null): ResolvedStyleDefaults {
  return mergeStyleDefaults(BUILTIN_STYLE_DEFAULTS, themeStyleDefaults(theme), board, user) as ResolvedStyleDefaults;
}

/**
 * Default box for a geo kind, or null to use the kind's natural size. A default w/h only
 * applies to the default kind (`geo.geo`, else rectangle) and only when both are set.
 */
export function defaultGeoSize(d: StyleDefaults, kind: string): [number, number] | null {
  const g = d.geo;
  if (!g || g.w === undefined || g.h === undefined) return null;
  return (g.geo ?? "rectangle") === kind ? [g.w, g.h] : null;
}

/**
 * Fill in the props a caller left out for a new shape of `type`. Never overwrites a given key.
 * Skips `fillColor` when the caller gave `color`. Geo w/h only via defaultGeoSize and only when
 * the caller gave neither; geo kind only when the caller left it out. Other types unchanged.
 */
export function applyStyleDefaults(type: string, props: Record<string, unknown>, d: StyleDefaults): Record<string, unknown> {
  if (!(STYLE_TYPES as readonly string[]).includes(type)) return props;
  const def = d[type as StyleType] as Record<string, unknown> | undefined;
  if (!def) return props;
  const out = { ...props };
  for (const [k, val] of Object.entries(def)) {
    if (val === undefined || k in out) continue;
    if (k === "fillColor" && "color" in props) continue;
    if (type === "geo" && (k === "w" || k === "h")) continue;
    out[k] = val;
  }
  if (type === "geo" && !("w" in props) && !("h" in props)) {
    const size = defaultGeoSize(d, String(out.geo ?? "rectangle"));
    if (size) { out.w = size[0]; out.h = size[1]; }
  }
  return out;
}
