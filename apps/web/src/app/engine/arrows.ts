import type { ArrowKind, BindingRecord, ShapeOf } from "@open-board/schema";
import type { Vec } from "./camera";
import { boxCenter, dist, rotateAround, segmentIntersection } from "./geom";
import type { ArrowEnds, ShapeGeom } from "./shapes";

export const ARROW_GAP = 6;

export function anchorPoint(g: ShapeGeom, anchor: { x: number; y: number }): Vec {
  const p = { x: g.box.x + g.box.w * anchor.x, y: g.box.y + g.box.h * anchor.y };
  return rotateAround(p, boxCenter(g.box), g.rotation);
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

/** Resolve arrow ends in page space, following bound shapes. */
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
  const pa = ga && bs ? anchorPoint(ga, bs.normalizedAnchor) : a;
  const pb = gb && be ? anchorPoint(gb, be.normalizedAnchor) : b;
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
