import type { ShapeRecord } from "@open-board/schema";
import { getShapeDef } from "./registry";

const MAX_DIM = 1e6;

/** Width / height from an svg `viewBox` (or width/height attributes), if any. */
function svgAspect(svg: string): number | null {
  const vb = /viewBox\s*=\s*["']\s*[-\d.e+]+[\s,]+[-\d.e+]+[\s,]+([\d.e+]+)[\s,]+([\d.e+]+)\s*["']/i.exec(svg);
  const w = Number(vb?.[1]), h = Number(vb?.[2]);
  return w > 0 && h > 0 && Number.isFinite(w / h) ? w / h : null;
}

/**
 * A shape's natural width / height: the size it gets when placed with a click.
 * Null when the shape has no fixed ratio (text, arrows, drawings, frames, GIFs).
 */
export function naturalAspect(s: ShapeRecord): number | null {
  switch (s.type) {
    case "geo": {
      const [w, h] = getShapeDef(s.props.geo).size ?? [1, 1];
      return w / h;
    }
    case "sticky":
    case "emoji":
      return 1;
    case "icon":
      return svgAspect(s.props.svg) ?? 1;
    default:
      return null;
  }
}

/**
 * New `{x, y, w, h}` that restores the natural ratio, keeping the center and the longer side.
 * Null when the shape has no natural ratio or already has it.
 */
export function resetAspectBox(s: ShapeRecord): { x: number; y: number; w: number; h: number } | null {
  const ratio = naturalAspect(s);
  if (ratio === null || !("h" in s.props)) return null;
  const { w, h } = s.props;
  if (Math.abs(w / h - ratio) < 1e-3) return null;
  const long = Math.max(w, h);
  let nw = ratio >= 1 ? long : long * ratio;
  let nh = ratio >= 1 ? long / ratio : long;
  const scale = Math.min(1, MAX_DIM / Math.max(nw, nh));
  nw = Math.max(1, Math.round(nw * scale));
  nh = Math.max(1, Math.round(nh * scale));
  return { x: s.x + (w - nw) / 2, y: s.y + (h - nh) / 2, w: nw, h: nh };
}
