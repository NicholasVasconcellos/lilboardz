/**
 * Shared record schema for Lil Boardz.
 *
 * Y.Doc layout (SCHEMA_VERSION 1):
 *   doc.getMap(ROOT_MAP)        -> Y.Map<id, Y.Map<field, value>>   (one Y.Map per record)
 *   doc.getMap(META_MAP)        -> { schemaVersion: number, name: string, theme?: string }
 * Record fields are stored flat on the record Y.Map. `props` and `meta` are
 * stored as plain JSON values (replaced as a whole on change).
 */
import { z } from "zod";
import { randomId } from "./ids";

export { randomId } from "./ids";
export * from "./room";

// No runtime code generation: the app's CSP forbids eval/new Function, and
// zod's JIT probe would otherwise log a CSP violation on every page load.
z.config({ jitless: true });

export const SCHEMA_VERSION = 1;
export const ROOT_MAP = "records";
export const META_MAP = "meta";

export const ShapeId = z.string().regex(/^shape:[A-Za-z0-9_-]{6,}$/);
export const BindingId = z.string().regex(/^binding:[A-Za-z0-9_-]{6,}$/);
export const PageId = z.string().regex(/^page:[A-Za-z0-9_-]{1,}$/);

export const COLORS = [
  "yellow", "orange", "red", "pink", "violet", "blue", "light-blue",
  "green", "light-green", "grey", "black", "white",
] as const;
export const Color = z.enum(COLORS);
export const Size = z.enum(["s", "m", "l", "xl"]);
export const Align = z.enum(["start", "middle", "end"]);
export const Fill = z.enum(["none", "semi", "solid", "white"]);
export const Dash = z.enum(["solid", "dashed", "dotted"]);
export const Geo = z.enum([
  "rectangle", "ellipse", "triangle", "diamond", "rounded",
  "speech", "parallelogram", "star", "hexagon", "pentagon", "octagon", "cross", "trapezoid", "arrow-right", "arrow-left",
]);
export const GEOS = Geo.options;
export const FONTS = ["sans", "serif", "mono", "hand"] as const;
export const Font = z.enum(FONTS);

const MAX_TEXT = 20_000;
const finite = z.number().finite();
const coord = finite.min(-1e7).max(1e7);
const dim = finite.min(1).max(1e6);

/**
 * Optional text styling shared by sticky, text and geo shapes (whole-record,
 * not per character). Missing fields mean the default look.
 */
const textStyle = {
  font: Font.optional(),
  /** Font size in page px; overrides the size preset for text. */
  fontSize: finite.min(4).max(400).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  textColor: Color.optional(),
  highlight: Color.optional(),
  /** Untrusted: always pass through safeLinkHref before use. */
  link: z.string().max(2048).optional(),
};

/** A comment on a shape, stored in `meta.comments` (validate with `parseComments`). */
export const Comment = z.object({
  id: z.string().min(1).max(64),
  text: z.string().min(1).max(2000),
  author: z.string().max(80),
  at: finite,
});
export type Comment = z.infer<typeof Comment>;
export const MAX_COMMENTS = 200;
export const Comments = z.array(Comment).max(MAX_COMMENTS);

/** Comments from a shape's meta; invalid data reads as no comments. */
export function parseComments(meta: unknown): Comment[] {
  const v = meta && typeof meta === "object" ? (meta as Record<string, unknown>).comments : undefined;
  if (v === undefined) return [];
  const r = Comments.safeParse(v);
  return r.success ? r.data : [];
}

const base = {
  id: ShapeId,
  parentId: z.union([PageId, ShapeId]),
  index: z.string().min(1).max(64),
  x: coord,
  y: coord,
  rotation: finite,
  opacity: finite.min(0).max(1),
  isLocked: z.boolean(),
  meta: z.record(z.string(), z.unknown()).default({}),
};

export const StickyProps = z.object({
  w: dim, h: dim, color: Color, size: Size, align: Align,
  text: z.string().max(MAX_TEXT), ...textStyle,
});
export const TextProps = z.object({
  w: dim, color: Color, size: Size, align: Align, autoSize: z.boolean(),
  text: z.string().max(MAX_TEXT), ...textStyle,
});
export const GeoProps = z.object({
  w: dim, h: dim, geo: Geo, color: Color, fill: Fill, dash: Dash, size: Size,
  align: Align, text: z.string().max(MAX_TEXT), ...textStyle,
  /** Fill color; defaults to `color` (the border color). */
  fillColor: Color.optional(),
  /** Border width in page px (0 = no border); defaults to the size preset. */
  strokeWidth: finite.min(0).max(40).optional(),
});
export const Point = z.object({ x: coord, y: coord });
export const ArrowKind = z.enum(["straight", "elbow", "curved"]);
export type ArrowKind = z.infer<typeof ArrowKind>;
export const Arrowhead = z.enum(["none", "arrow", "dot"]);
export type Arrowhead = z.infer<typeof Arrowhead>;
export const ArrowProps = z.object({
  start: Point, end: Point, bend: finite, color: Color, dash: Dash, size: Size,
  /** Line route. Optional so older records stay valid; missing = "straight". */
  kind: ArrowKind.optional(),
  arrowheadStart: Arrowhead,
  arrowheadEnd: Arrowhead,
  text: z.string().max(MAX_TEXT),
});
export const DrawProps = z.object({
  points: z.array(z.tuple([coord, coord, finite.min(0).max(1)])).max(20_000),
  color: Color, size: Size, isHighlighter: z.boolean(), isComplete: z.boolean(),
});
export const FrameProps = z.object({ w: dim, h: dim, name: z.string().max(200) });

export const ShapeRecord = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("sticky"), props: StickyProps }),
  z.object({ ...base, type: z.literal("text"), props: TextProps }),
  z.object({ ...base, type: z.literal("geo"), props: GeoProps }),
  z.object({ ...base, type: z.literal("arrow"), props: ArrowProps }),
  z.object({ ...base, type: z.literal("draw"), props: DrawProps }),
  z.object({ ...base, type: z.literal("frame"), props: FrameProps }),
]);
export type ShapeRecord = z.infer<typeof ShapeRecord>;
export type ShapeType = ShapeRecord["type"];
export type ShapeOf<T extends ShapeType> = Extract<ShapeRecord, { type: T }>;

export const BindingRecord = z.object({
  id: BindingId,
  type: z.literal("arrow"),
  fromId: ShapeId,
  toId: ShapeId,
  terminal: z.enum(["start", "end"]),
  normalizedAnchor: z.object({ x: finite.min(0).max(1), y: finite.min(0).max(1) }),
  isPrecise: z.boolean(),
});
export type BindingRecord = z.infer<typeof BindingRecord>;

export const AnyRecord = z.union([ShapeRecord, BindingRecord]);
export type AnyRecord = z.infer<typeof AnyRecord>;

export function isShape(r: AnyRecord): r is ShapeRecord {
  return r.id.startsWith("shape:");
}

export function parseRecord(value: unknown): AnyRecord | null {
  const r = AnyRecord.safeParse(value);
  return r.success ? r.data : null;
}

export const createShapeId = () => `shape:${randomId()}`;
export const createBindingId = () => `binding:${randomId()}`;
export const DEFAULT_PAGE_ID = "page:main";

/**
 * Board-wide caps against oversized boards (remote peers and file imports).
 * Records past these are ignored.
 */
export const MAX_RECORDS = 20_000;
export const MAX_TOTAL_POINTS = 500_000;

export * from "./theme";
export { THEMES, DEFAULT_THEME_ID, classic, getTheme, isThemeId, themePatch, type ThemePatchOptions } from "./themes";
