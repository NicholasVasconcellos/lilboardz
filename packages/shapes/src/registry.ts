import { GEO_ID_RE } from "@open-board/schema";
import { flatten, hull, transform, type Ops, type Pt, type Rect } from "./path";

/**
 * One shape kind. Geometry is a function of the shape's own box (w x h, origin top-left),
 * so shapes stretch cleanly and details (corner radius, cylinder caps) can stay a fixed size.
 */
export interface ShapeDef {
  /** Stored in `props.geo`. Built-ins: plain kebab id. Pack shapes: `<packId>/<shapeId>`. */
  id: string;
  label: string;
  keywords?: string[];
  /** Size when placed with a single click. */
  size?: [number, number];
  /** Main outline: filled with the fill color and stroked. */
  body(w: number, h: number): Ops;
  /** Body is stroke-only (braces, brackets). Hit area becomes the whole box. */
  open?: boolean;
  /** Fill + stroke each subpath of the body in order (stacked documents). */
  layered?: boolean;
  /** Extra stroke-only detail drawn on top (inner lines, markers). */
  lines?(w: number, h: number): Ops;
  /** Detail filled with the stroke color, even-odd (solid dots, thick rings, header bands). */
  ink?(w: number, h: number): Ops;
  /** Where the label goes, inside the box. Default: the whole box. */
  text?(w: number, h: number): Rect;
  /** Extra strokes shown only in the picker icon (e.g. placeholder text lines). */
  preview?(w: number, h: number): Ops;
  /** Forced dash pattern (BPMN group). */
  dash?: "dashed" | "dotted";
}

export interface CategoryInfo {
  id: string;
  label: string;
  shapes: string[];
  /** Set for shapes loaded from a pack. */
  pack?: { id: string; version?: string; license?: string; source?: string; author?: string };
}

export interface ShapeParts {
  def: ShapeDef;
  body: Ops;
  lines: Ops;
  ink: Ops;
  preview: Ops;
  text: Rect;
}

const defs = new Map<string, ShapeDef>();
const categories = new Map<string, CategoryInfo>();
const listeners = new Set<() => void>();
let version = 0;

export const FALLBACK_SHAPE = "rectangle";

export function isValidShapeId(id: string): boolean {
  return GEO_ID_RE.test(id);
}

export function defineShape(def: ShapeDef): ShapeDef {
  if (!isValidShapeId(def.id)) throw new Error(`invalid shape id: ${def.id}`);
  defs.set(def.id, def);
  bump();
  return def;
}

/** Add or replace a category (shapes must already be defined). */
export function defineCategory(c: CategoryInfo) {
  const missing = c.shapes.filter((s) => !defs.has(s));
  if (missing.length) throw new Error(`unknown shapes in ${c.id}: ${missing.join(", ")}`);
  categories.set(c.id, { ...c, shapes: [...c.shapes] });
  bump();
}

/** Remove a category and the shapes only it used (pack unload). */
export function removeCategory(id: string) {
  const c = categories.get(id);
  if (!c) return;
  categories.delete(id);
  const still = new Set([...categories.values()].flatMap((x) => x.shapes));
  for (const s of c.shapes) if (!still.has(s) && c.pack) defs.delete(s);
  bump();
}

export function hasShape(id: string): boolean {
  return defs.has(id);
}

/** Definition for a stored geo id. Unknown ids (pack not loaded here) draw as a rectangle. */
export function getShapeDef(id: string): ShapeDef {
  return defs.get(id) ?? defs.get(FALLBACK_SHAPE)!;
}

export function listShapes(): ShapeDef[] {
  return [...defs.values()];
}

export function listCategories(): CategoryInfo[] {
  return [...categories.values()];
}

export function getCategory(id: string): CategoryInfo | undefined {
  return categories.get(id);
}

/** Case-insensitive match on label, id, keywords and category label. Order follows categories. */
export function searchShapes(query: string): ShapeDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const out: ShapeDef[] = [];
  for (const c of categories.values()) {
    for (const id of c.shapes) {
      if (seen.has(id)) continue;
      const d = defs.get(id)!;
      const hay = [d.label, d.id, c.label, ...(d.keywords ?? [])].join(" ").toLowerCase();
      if (words.every((w) => hay.includes(w))) {
        seen.add(id);
        out.push(d);
      }
    }
  }
  return out;
}

/** Registry changes (packs loaded/unloaded). Returns an unsubscribe function. */
export function onShapesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const registryVersion = () => version;

function bump() {
  version++;
  cache.clear();
  for (const fn of listeners) fn();
}

// ---- geometry cache (render runs every frame) ----
const cache = new Map<string, ShapeParts>();
const CACHE_MAX = 2000;

/**
 * Geometry of a shape at w x h, in box space. flipX / flipY mirror it inside its box
 * (the text area moves with it; the text itself is never mirrored).
 */
export function shapeParts(id: string, w: number, h: number, flipX = false, flipY = false): ShapeParts {
  const key = `${id}|${w}|${h}|${flipX ? 1 : 0}${flipY ? 1 : 0}`;
  let p = cache.get(key);
  if (p) return p;
  const def = getShapeDef(id);
  const sx = flipX ? -1 : 1, sy = flipY ? -1 : 1, tx = flipX ? w : 0, ty = flipY ? h : 0;
  const m = (o: Ops): Ops => (flipX || flipY ? transform(o, sx, sy, tx, ty) : o);
  const t = def.text?.(w, h) ?? { x: 0, y: 0, w, h };
  p = {
    def,
    body: m(def.body(w, h)),
    lines: m(def.lines?.(w, h) ?? []),
    ink: m(def.ink?.(w, h) ?? []),
    preview: m(def.preview?.(w, h) ?? []),
    // Labels under the shape (t.y >= h) stay under it on a vertical flip.
    text: {
      x: flipX ? w - t.x - t.w : t.x,
      y: flipY && t.y < h ? h - t.y - t.h : t.y,
      w: t.w, h: t.h,
    },
  };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, p);
  return p;
}

/** Closed outline used for hit testing, selection and arrow attachment (box space). */
export function hitOutline(id: string, w: number, h: number, flipX = false, flipY = false): Pt[] {
  const { def, body } = shapeParts(id, w, h, flipX, flipY);
  const box = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  if (def.open) return box;
  const subs = flatten(body);
  if (!subs.length) return box;
  if (subs.length === 1) {
    const pts = subs[0]!.pts;
    const a = pts[0]!, b = pts[pts.length - 1]!;
    return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 ? pts.slice(0, -1) : pts;
  }
  return hull(subs.flatMap((s) => s.pts));
}
