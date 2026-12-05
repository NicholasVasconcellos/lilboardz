/** Length-based positions along an open polyline (arrow routes). */
import type { Vec } from "./camera";
import { dist } from "./geom";

export function polylineLength(pts: readonly Vec[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1]!, pts[i]!);
  return n;
}

/** Point at fraction t (0..1, clamped) of the length. [] -> {0,0}; zero length -> pts[0]. */
export function polylineAt(pts: readonly Vec[], t: number): Vec {
  if (!pts.length) return { x: 0, y: 0 };
  return walk(pts, t).p;
}

/** Vertices from the start up to polylineAt(t), ending exactly there. t <= 0 -> [pts[0]]. */
export function polylinePrefix(pts: readonly Vec[], t: number): Vec[] {
  if (!pts.length) return [];
  if (!(t > 0)) return [{ ...pts[0]! }];
  const { i, p } = walk(pts, t);
  return [...pts.slice(0, i + 1), p];
}

/** Segment index i (the point lies on pts[i]..pts[i+1]) and the point. */
function walk(pts: readonly Vec[], t: number): { i: number; p: Vec } {
  const total = polylineLength(pts);
  const first = pts[0]!;
  if (total <= 0 || !(t > 0)) return { i: 0, p: { x: first.x, y: first.y } };
  let left = Math.min(1, t) * total;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const d = dist(a, b);
    if (left <= d || i === pts.length - 1) {
      const k = d > 0 ? Math.min(1, left / d) : 0;
      return { i: i - 1, p: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } };
    }
    left -= d;
  }
  return { i: 0, p: { x: first.x, y: first.y } };
}
