/**
 * Shared record schema for Lil Boardz.
 *
 * Y.Doc layout (SCHEMA_VERSION 1):
 *   doc.getMap(ROOT_MAP)        -> Y.Map<id, Y.Map<field, value>>   (one Y.Map per record)
 *   doc.getMap(META_MAP)        -> { schemaVersion: number, name: string, icon?: BoardIcon, theme?: string, styleDefaults?: StyleDefaults }
 *   doc.getMap("versions")      -> saved versions of the board (see ./versions, outside the undo scope)
 * Record fields are stored flat on the record Y.Map. `props` and `meta` are
 * stored as plain JSON values (replaced as a whole on change).
 */
import { z } from "zod";
import { randomId } from "./ids";
import { isSafeSvg } from "./svg";
import { EmbedSource } from "./embed";

export { randomId } from "./ids";
export * from "./room";
export * from "./svg";
export * from "./packs";
export * from "./library";
export * from "./comments";
export * from "./meta";
export * from "./elbow";
export * from "./graph";
export * from "./layout";
export * from "./layoutArrows";
export * from "./keymap";
export * from "./connect";
export * from "./select";
export * from "./placement";
export * from "./arrowEnd";
export * from "./tutorial";
export * from "./text";
export * from "./engage/constants";
export * from "./engage/types";
export * from "./engage/registry";
export * from "./engage/csv";
export * from "./engage/choice";
export * from "./tally";
import "./engage/kinds";
import { isStorableDef, isStorableResults } from "./engage/registry";
import { StoredSnapshot, type StoredDef } from "./engage/types";

// No runtime code generation: the app's CSP forbids eval/new Function, and
// zod's JIT probe would otherwise log a CSP violation on every page load.
z.config({ jitless: true });

export const SCHEMA_VERSION = 1;
export const ROOT_MAP = "records";
export const META_MAP = "meta";

export const ShapeId = z.string().regex(/^shape:[A-Za-z0-9_-]{6,}$/);
export const BindingId = z.string().regex(/^binding:[A-Za-z0-9_-]{6,}$/);
export const PageId = z.string().regex(/^page:[A-Za-z0-9_-]{1,}$/);

export { COLORS, ColorValueSchema as Color, HEX_COLOR_RE, isHexColor, type NamedColor, type HexColor, type ColorValue } from "./colors";
import { ColorValueSchema as Color } from "./colors";
export const Size = z.enum(["s", "m", "l", "xl"]);
export const Align = z.enum(["start", "middle", "end"]);
export const Fill = z.enum(["none", "semi", "solid", "white"]);
export const Dash = z.enum(["solid", "dashed", "dotted", "dashdot"]);
/**
 * Shape kind id (see @open-board/shapes). Open-ended so new built-ins and shape packs
 * (`<packId>/<shapeId>`) don't need a schema change; clients draw unknown ids as rectangles.
 */
export const GEO_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}(\/[a-z0-9][a-z0-9-]{0,63})?$/;
export const Geo = z.string().regex(GEO_ID_RE);
/** Common shape kinds (quick picks). The full list lives in @open-board/shapes. */
export const GEOS = [
  "rectangle", "ellipse", "triangle", "diamond", "rounded",
  "speech", "parallelogram", "star", "hexagon", "pentagon", "octagon", "cross", "trapezoid", "arrow-right", "arrow-left",
] as const;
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
  /** Mirrored left-right / top-bottom inside its box (text is not mirrored). */
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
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
  /**
   * Elbow only: a hand-edited route (segments dragged by the user). Lanes are
   * relative to the arrow's x (vertical segments) or y (horizontal ones).
   * Missing = automatic routing. See `ManualRoute` in ./elbow.
   */
  route: z.object({ axis: z.enum(["x", "y"]), lanes: z.array(coord).max(32) }).optional(),
});
export const DrawProps = z.object({
  points: z.array(z.tuple([coord, coord, finite.min(0).max(1)])).max(20_000),
  color: Color, size: Size, isHighlighter: z.boolean(), isComplete: z.boolean(),
});
export const FrameProps = z.object({ w: dim, h: dim, name: z.string().max(200) });
/**
 * An SVG shape from a shape pack (or any imported SVG). The cleaned SVG is stored on the
 * record so every peer can draw it without having the pack. `color` replaces currentColor.
 */
export const IconProps = z.object({
  w: dim, h: dim,
  svg: z.string().refine(isSafeSvg, "unsafe or invalid svg"),
  name: z.string().max(200),
  color: Color,
  /** Background box behind the icon (missing = none). Same values as geo `fill`. */
  fill: Fill.optional(),
  /** Background color (missing = white). */
  fillColor: Color.optional(),
  /** Outline color for the background box (missing = no outline). */
  strokeColor: Color.optional(),
  /** Where it came from (pack id / shape id), for search and swapping. */
  pack: z.string().max(100).optional(),
  shape: z.string().max(100).optional(),
  /** Mirrored left-right / top-bottom inside its box. */
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
});

/**
 * Emoji: one emoji (may be a ZWJ/skin-tone/flag/keycap sequence), drawn with the
 * viewer's system emoji font. Only emoji characters are allowed, so this can't
 * carry arbitrary text.
 */
const EMOJI_RE = /^(?:[\p{Extended_Pictographic}\p{Emoji_Component}\p{Regional_Indicator}\u200d\ufe0f\u20e3])+$/u;
const EMOJI_CORE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;
export function isEmojiText(s: string): boolean {
  return s.length > 0 && s.length <= 32 && EMOJI_RE.test(s) && EMOJI_CORE.test(s);
}
export const EmojiText = z.string().max(32).refine(isEmojiText, "must be a single emoji");
export const EmojiProps = z.object({
  w: dim, h: dim, emoji: EmojiText,
  /** Sticker look: white die-cut outline and drop shadow. */
  sticker: z.boolean(),
});

/**
 * GIF from GIPHY, stored as its media id (never a URL). The app builds the
 * media URL itself (see `gifMediaUrl`), so board data can't point anywhere else.
 */
export const GIF_PROVIDERS = ["giphy"] as const;
export const GifId = z.string().regex(/^[A-Za-z0-9]{4,64}$/);
export const GifProps = z.object({
  w: dim, h: dim, provider: z.enum(GIF_PROVIDERS), gifId: GifId, alt: z.string().max(200),
});
export type GifFormat = "mp4" | "gif" | "webp";
/** Media URL for a GIPHY id. Ids are validated, so the URL stays on i.giphy.com. */
export function gifMediaUrl(gifId: string, format: GifFormat = "mp4"): string {
  if (!GifId.safeParse(gifId).success) throw new Error("bad gif id");
  return `https://i.giphy.com/media/${gifId}/giphy.${format}`;
}

export * from "./embed";
export * from "./embedHosts";

/** Web embed. `source` is validated ids (or a checked https URL for `web`); the app builds the iframe URL itself. */
export const EmbedProps = z.object({ w: dim, h: dim, title: z.string().max(200), source: EmbedSource });

/**
 * Audience activity card (engage). `def` is the activity definition: a known kind's
 * def, or an unknown kind's def kept as is (drawn as "Update needed"). Live results
 * are a separate top-level record field `results` (snapshot written by the bridge).
 */
export const ActivityProps = z.object({
  w: dim,
  h: dim,
  def: z.custom<StoredDef>(isStorableDef, "invalid activity definition"),
});
/** "Join instructions" card: QR and link for the board's live engage session. Stores no session data. */
export const JoinCardProps = z.object({ w: dim, h: dim, hideQr: z.boolean() });

export const ShapeRecord = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("sticky"), props: StickyProps }),
  z.object({ ...base, type: z.literal("text"), props: TextProps }),
  z.object({ ...base, type: z.literal("geo"), props: GeoProps }),
  z.object({ ...base, type: z.literal("arrow"), props: ArrowProps }),
  z.object({ ...base, type: z.literal("draw"), props: DrawProps }),
  z.object({ ...base, type: z.literal("frame"), props: FrameProps }),
  z.object({ ...base, type: z.literal("icon"), props: IconProps }),
  z.object({ ...base, type: z.literal("emoji"), props: EmojiProps }),
  z.object({ ...base, type: z.literal("gif"), props: GifProps }),
  z.object({ ...base, type: z.literal("embed"), props: EmbedProps }),
  z
    .object({ ...base, type: z.literal("activity"), props: ActivityProps, results: StoredSnapshot.nullable().optional() })
    .refine((r) => isStorableResults(r.props.def, r.results?.data), "activity results over the kind's snapshot cap"),
  z.object({ ...base, type: z.literal("joincard"), props: JoinCardProps }),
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

/** A side of a shape. Connections attach at a side's midpoint by default. */
export type ConnectionSide = "top" | "right" | "bottom" | "left";
export const CONNECTION_SIDES: readonly ConnectionSide[] = ["top", "right", "bottom", "left"];
/**
 * Box-normalized anchor of each side's midpoint. A binding with `isPrecise: true`
 * keeps its contact at `normalizedAnchor` projected onto the shape's outline
 * (fixed as the shapes move); `isPrecise: false` is the legacy auto-clipping end.
 */
export const SIDE_ANCHORS: Readonly<Record<ConnectionSide, { readonly x: number; readonly y: number }>> = {
  top: { x: 0.5, y: 0 },
  right: { x: 1, y: 0.5 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
};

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
/** Total icon SVG text (bytes, as string length) a board loads, renders and writes. */
export const MAX_TOTAL_SVG_BYTES = 8_000_000;

export interface CollectedRecords {
  records: AnyRecord[];
  /** Invalid records and repeated ids. */
  skipped: number;
  /** Valid records left out for MAX_RECORDS / MAX_TOTAL_POINTS / MAX_TOTAL_SVG_BYTES. */
  overLimit: number;
}

/** Parse untrusted records (file import, saved versions): first copy of each id wins, board caps apply. */
export function collectRecords(raw: readonly unknown[]): CollectedRecords {
  const records: AnyRecord[] = [];
  let skipped = 0;
  let overLimit = 0;
  let points = 0;
  let svgBytes = 0;
  const seen = new Set<string>();
  for (const r of raw) {
    if (records.length >= MAX_RECORDS) {
      overLimit++;
      continue;
    }
    const rec = parseRecord(r);
    if (!rec || seen.has(rec.id)) {
      skipped++;
      continue;
    }
    const n = "type" in rec && rec.type === "draw" ? rec.props.points.length : 0;
    const b = "type" in rec && rec.type === "icon" ? rec.props.svg.length : 0;
    if (points + n > MAX_TOTAL_POINTS || svgBytes + b > MAX_TOTAL_SVG_BYTES) {
      overLimit++;
      continue;
    }
    points += n;
    svgBytes += b;
    seen.add(rec.id);
    records.push(rec);
  }
  return { records, skipped, overLimit };
}

export * from "./theme";
export * from "./styleDefaults";
export * from "./defaultNode";
export { THEMES, DEFAULT_THEME_ID, classic, getTheme, isThemeId, themePatch, type ThemePatchOptions } from "./themes";
