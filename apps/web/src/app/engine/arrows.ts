import { CONNECTION_SIDES, SIDE_ANCHORS, type ArrowKind, type BindingRecord, type ShapeOf } from "@open-board/schema";
import type { Vec } from "./camera";
import { boxCenter, dist, rotateAround, segmentIntersection } from "./geom";
import type { ArrowEnds, ShapeGeom } from "./shapes";

export const ARROW_GAP = 6;

export function anchorPoint(g: ShapeGeom, anchor: { x: number; y: number }): Vec {
  const p = { x: g.box.x + g.box.w * anchor.x, y: g.box.y + g.box.h * anchor.y };
  return rotateAround(p, boxCenter(g.box), g.rotation);
}

/** Normalized anchors of each side's midpoint (default contact points). */
export const EDGE_MIDPOINTS = SIDE_ANCHORS;

/** Closest point on a closed polygon, with the index of the segment it lies on. */
export function nearestOnOutline(p: Vec, outline: readonly Vec[]): { point: Vec; seg: number } {
  let best: Vec = outline[0] ?? p;
  let bestSeg = 0;
  let bestD = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = dist(p, q);
    if (d < bestD) {
      bestD = d;
      best = q;
      bestSeg = i;
    }
  }
  return { point: best, seg: bestSeg };
}

/** Page point to a box-normalized anchor (inverse of `anchorPoint`), clamped to 0..1. */
export function pageToAnchor(g: ShapeGeom, p: Vec): { x: number; y: number } {
  const q = rotateAround(p, boxCenter(g.box), -g.rotation);
  const clamp = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5);
  return {
    x: g.box.w > 0 ? clamp((q.x - g.box.x) / g.box.w) : 0.5,
    y: g.box.h > 0 ? clamp((q.y - g.box.y) / g.box.h) : 0.5,
  };
}

/**
 * Fixed contact point for an anchor: the anchor projected onto the outline,
 * pushed `gap` px outward. Works for any outline (ellipse, diamond, ...).
 */
export function contactPoint(g: ShapeGeom, anchor: { x: number; y: number }, gap = ARROW_GAP): Vec {
  const ap = anchorPoint(g, anchor);
  const pts = g.outline;
  if (pts.length < 2) return ap;
  const { point, seg } = nearestOnOutline(ap, pts);
  if (!gap) return point;
  // Outward normal from the outline's winding: right for concave shapes, no probe point needed.
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    area += p.x * q.y - q.x * p.y;
  }
  const sign = area >= 0 ? 1 : -1;
  const n = pts.length;
  const normal = (i: number): Vec | null => {
    const a = pts[((i % n) + n) % n]!;
    const b = pts[(((i + 1) % n) + n) % n]!;
    const len = dist(a, b);
    return len > 0 ? { x: (sign * (b.y - a.y)) / len, y: (-sign * (b.x - a.x)) / len } : null;
  };
  let nv = normal(seg);
  // On a vertex, use the bisector of the two edges' normals so the end clears the corner.
  const a = pts[seg]!;
  const b = pts[(seg + 1) % n]!;
  const other = dist(point, a) < 1e-6 ? normal(seg - 1) : dist(point, b) < 1e-6 ? normal(seg + 1) : null;
  if (nv && other) {
    const sx = nv.x + other.x;
    const sy = nv.y + other.y;
    const l = Math.hypot(sx, sy);
    if (l > 1e-6) nv = { x: sx / l, y: sy / l };
  }
  if (!nv) {
    const c = boxCenter(g.box);
    const d = dist(point, c) || 1;
    nv = { x: (point.x - c.x) / d, y: (point.y - c.y) / d };
  }
  return { x: point.x + nv.x * gap, y: point.y + nv.y * gap };
}

/** The side midpoint whose contact point is nearest `p`. */
export function midpointAnchorNear(g: ShapeGeom, p: Vec): { x: number; y: number } {
  let best = EDGE_MIDPOINTS.top;
  let bestD = Infinity;
  for (const side of CONNECTION_SIDES) {
    const d = dist(contactPoint(g, EDGE_MIDPOINTS[side], 0), p);
    if (d < bestD) {
      bestD = d;
      best = EDGE_MIDPOINTS[side];
    }
  }
  return { ...best };
}

/** Anchor for sliding a contact to `p` along the outline; snaps to a side midpoint within `snap` px. */
export function slideAnchor(g: ShapeGeom, p: Vec, snap: number): { x: number; y: number } {
  const on = nearestOnOutline(p, g.outline).point;
  const mid = midpointAnchorNear(g, on);
  if (dist(contactPoint(g, mid, 0), on) <= snap) return mid;
  return pageToAnchor(g, on);
}

/** Where the segment from `from` toward `to` first enters the outline (or `to` if never). */
export function clipToOutline(from: Vec, to: Vec, outline: Vec[], gap = ARROW_GAP): Vec {
  let best: Vec | null = null;
  let bestD = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const hit = segmentIntersection(from, to, outline[i]!, outline[(i + 1) % outline.length]!);
    if (hit) {
      const d = dist(from, hit);
      if (d < bestD) {
        bestD = d;
        best = hit;
      }
    }
  }
  if (!best) return to;
  const total = dist(from, best);
  if (total <= gap) return best;
  const t = (total - gap) / total;
  return { x: from.x + (best.x - from.x) * t, y: from.y + (best.y - from.y) * t };
}

/**
 * Resolve arrow ends in page space, following bound shapes.
 * Precise bindings keep a fixed contact point on the outline (it follows the
 * shape, never slides). Legacy non-precise ones clip toward the other end.
 */
export function resolveArrowEnds(
  arrow: ShapeOf<"arrow">,
  bindings: readonly BindingRecord[],
  getTargetGeom: (id: string) => ShapeGeom | null,
): ArrowEnds {
  let a = { x: arrow.x + arrow.props.start.x, y: arrow.y + arrow.props.start.y };
  let b = { x: arrow.x + arrow.props.end.x, y: arrow.y + arrow.props.end.y };
  const bs = bindings.find((x) => x.terminal === "start");
  const be = bindings.find((x) => x.terminal === "end");
  const ga = bs ? getTargetGeom(bs.toId) : null;
  const gb = be ? getTargetGeom(be.toId) : null;
  const pa = ga && bs ? (bs.isPrecise ? contactPoint(ga, bs.normalizedAnchor) : anchorPoint(ga, bs.normalizedAnchor)) : a;
  const pb = gb && be ? (be.isPrecise ? contactPoint(gb, be.normalizedAnchor) : anchorPoint(gb, be.normalizedAnchor)) : b;
  a = pa;
  b = pb;
  if (ga && bs && !bs.isPrecise && !(gb && ga === gb)) a = clipToOutline(pb, pa, ga.outline);
  if (gb && be && !be.isPrecise && !(ga && ga === gb)) b = clipToOutline(pa, pb, gb.outline);
  return { a, b };
}

const CURVE_STEPS = 32;

/**
 * Page-space polyline the arrow is drawn along, from `a` to `b`.
 * straight: [a, b]. elbow: right-angle route (dominant axis first); `bend`
 * shifts the middle segment from halfway. curved: quadratic curve; `bend` is
 * the mid-point offset from the chord (0 = default curve).
 */
export function arrowRoute(kind: ArrowKind | undefined, a: Vec, b: Vec, bend: number): Vec[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (kind === "elbow") {
    if (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) return [a, b];
    if (Math.abs(dx) >= Math.abs(dy)) {
      const mx = a.x + dx / 2 + bend;
      return [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
    }
    const my = a.y + dy / 2 + bend;
    return [a, { x: a.x, y: my }, { x: b.x, y: my }, b];
  }
  if (kind === "curved") {
    const len = Math.hypot(dx, dy);
    if (len < 1) return [a, b];
    const off = bend !== 0 ? bend : len * 0.25;
    // Control point: twice the mid-point offset, so the curve passes `off` from the chord.
    const c = { x: (a.x + b.x) / 2 + (-dy / len) * off * 2, y: (a.y + b.y) / 2 + (dx / len) * off * 2 };
    const pts: Vec[] = [];
    for (let i = 0; i <= CURVE_STEPS; i++) {
      const t = i / CURVE_STEPS;
      const u = 1 - t;
      pts.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
    }
    return pts;
  }
  return [a, b];
}

/** Point halfway along a polyline (by length). Used for arrow labels. */
export function polylineMid(pts: readonly Vec[]): Vec {
  if (pts.length < 2) return pts[0] ?? { x: 0, y: 0 };
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  let half = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1]!;
    const q = pts[i]!;
    const d = dist(p, q);
    if (d >= half && d > 0) return { x: p.x + ((q.x - p.x) * half) / d, y: p.y + ((q.y - p.y) * half) / d };
    half -= d;
  }
  return pts[pts.length - 1]!;
}

/** Where the arrow's bend handle sits: middle of the elbow's middle segment, else halfway along. */
export function bendHandlePoint(route: readonly Vec[]): Vec {
  if (route.length === 4) return { x: (route[1]!.x + route[2]!.x) / 2, y: (route[1]!.y + route[2]!.y) / 2 };
  return polylineMid(route);
}

/**
 * Props for dragging the bend handle of an arrow from `a` to `b` to page point `p`.
 * Elbow: moves the middle segment. Straight/curved: curves through `p`;
 * dragging back near the chord snaps to straight.
 */
export function bendFromDrag(kind: ArrowKind | undefined, a: Vec, b: Vec, p: Vec): { kind: ArrowKind; bend: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (kind === "elbow") {
    const bend = Math.abs(dx) >= Math.abs(dy) ? p.x - (a.x + dx / 2) : p.y - (a.y + dy / 2);
    return { kind, bend };
  }
  const len = Math.hypot(dx, dy);
  if (len < 1) return { kind: kind ?? "straight", bend: 0 };
  const bend = (p.x - (a.x + b.x) / 2) * (-dy / len) + (p.y - (a.y + b.y) / 2) * (dx / len);
  if (Math.abs(bend) < 4) return { kind: "straight", bend: 0 };
  return { kind: "curved", bend };
}
