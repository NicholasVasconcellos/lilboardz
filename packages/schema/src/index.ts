/**
 * Shared record schema for Open Board.
 *
 * Y.Doc layout (SCHEMA_VERSION 1):
 *   doc.getMap(ROOT_MAP)        -> Y.Map<id, Y.Map<field, value>>   (one Y.Map per record)
 *   doc.getMap(META_MAP)        -> { schemaVersion: number, name: string }
 * Record fields are stored flat on the record Y.Map. `props` and `meta` are
 * stored as plain JSON values (replaced as a whole on change).
 */
import { z } from "zod";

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
export const Fill = z.enum(["none", "semi", "solid"]);
export const Dash = z.enum(["solid", "dashed", "dotted"]);
export const Geo = z.enum(["rectangle", "ellipse", "triangle", "diamond", "rounded"]);

const MAX_TEXT = 20_000;
const finite = z.number().finite();
const coord = finite.min(-1e7).max(1e7);
const dim = finite.min(1).max(1e6);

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
  text: z.string().max(MAX_TEXT),
});
export const TextProps = z.object({
  w: dim, color: Color, size: Size, align: Align, autoSize: z.boolean(),
  text: z.string().max(MAX_TEXT),
});
export const GeoProps = z.object({
  w: dim, h: dim, geo: Geo, color: Color, fill: Fill, dash: Dash, size: Size,
  align: Align, text: z.string().max(MAX_TEXT),
});
export const Point = z.object({ x: coord, y: coord });
export const ArrowProps = z.object({
  start: Point, end: Point, bend: finite, color: Color, dash: Dash, size: Size,
  arrowheadStart: z.enum(["none", "arrow", "dot"]),
  arrowheadEnd: z.enum(["none", "arrow", "dot"]),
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

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function randomId(len = 16): string {
  // Rejection sampling: 256 % 62 != 0, so plain modulo would bias the first 8 chars.
  const limit = 256 - (256 % ID_ALPHABET.length); // 248
  let s = "";
  while (s.length < len) {
    const bytes = new Uint8Array(len * 2);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit) s += ID_ALPHABET[b % ID_ALPHABET.length];
      if (s.length === len) break;
    }
  }
  return s;
}
export const createShapeId = () => `shape:${randomId()}`;
export const createBindingId = () => `binding:${randomId()}`;
/** Board ids are long and random so links can't be guessed (legal/security requirement). */
export const createBoardId = () => randomId(22);
export const DEFAULT_PAGE_ID = "page:main";
