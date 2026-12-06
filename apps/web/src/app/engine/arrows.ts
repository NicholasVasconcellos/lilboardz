import { CONNECTION_SIDES, SIDE_ANCHORS, cardinal, elbowLayout, type ArrowKind, type ConnectionSide, type ElbowBoxes, type BindingRecord, type ShapeOf } from "@open-board/schema";
import type { Vec } from "./camera";
import { boxCenter, dist, rotateAround, segmentIntersection } from "./geom";
import type { ArrowEnds, ShapeGeom } from "./shapes";

/** Space between a bound arrow end and the shape's edge: none, the tip touches the edge. */
export const ARROW_GAP = 0;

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
  return contactWithNormal(g, anchor, gap).point;
}

/** Polygons with up to this many points snap to vertices and edge midpoints; more is a curve. */
export const MAX_SNAP_VERTICES = 16;

/** The shape's own outline (before theme rounding / wobble): what connections snap to. */
const snapOutline = (g: ShapeGeom): Vec[] => g.baseOutline ?? g.outline;
const isPolygon = (o: readonly Vec[]) => o.length >= 3 && o.length <= MAX_SNAP_VERTICES;
const sameAnchor = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;

/** Nearest point of `pts` to `p`. */
function nearestOf(pts: readonly Vec[], p: Vec): Vec {
  let best = pts[0]!;
  for (const q of pts) if (dist(q, p) < dist(best, p)) best = q;
  return best;
}

/** Vertices and edge midpoints of a polygon outline. */
function polygonSnaps(o: readonly Vec[]): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < o.length; i++) {
    const a = o[i]!;
    const b = o[(i + 1) % o.length]!;
    out.push(a);
    if (dist(a, b) > 1e-6) out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  return out;
}

/**
 * Where a side's connection point sits on the real outline: the ray from the
 * shape's centre toward that side's box midpoint meets the outline there (a
 * chevron's notch, a triangle's slanted edge), snapped to the nearest vertex
 * or edge midpoint of polygon shapes.
 */
export function sidePoint(g: ShapeGeom, side: ConnectionSide): Vec {
  const o = snapOutline(g);
  const m = anchorPoint(g, SIDE_ANCHORS[side]);
  if (o.length < 2) return m;
  const c = boxCenter(g.box);
  const far = { x: c.x + (m.x - c.x) * 1.5, y: c.y + (m.y - c.y) * 1.5 };
  let hit: Vec | null = null;
  for (let i = 0; i < o.length; i++) {
    const p = segmentIntersection(c, far, o[i]!, o[(i + 1) % o.length]!);
    if (p && (!hit || dist(c, p) < dist(c, hit))) hit = p;
  }
  const on = hit ?? nearestOnOutline(m, o).point;
  return isPolygon(o) ? nearestOf(polygonSnaps(o), on) : on;
}

/**
 * Points a connection snaps to: every vertex and edge midpoint of a polygon
 * shape; for curves (ellipses, clouds), the four side points.
 */
export function snapPoints(g: ShapeGeom): Vec[] {
  const o = snapOutline(g);
  if (isPolygon(o)) return polygonSnaps(o);
  return CONNECTION_SIDES.map((side) => sidePoint(g, side));
}

/** Anchor for a snap point: a side's own anchor when it is that side's point, else its box position. */
function anchorForSnap(g: ShapeGeom, p: Vec): { x: number; y: number } {
  for (const side of CONNECTION_SIDES) if (dist(sidePoint(g, side), p) < 1e-6) return { ...SIDE_ANCHORS[side] };
  return pageToAnchor(g, p);
}

/** `contactPoint` plus the outline's outward unit normal there. */
export function contactWithNormal(g: ShapeGeom, anchor: { x: number; y: number }, gap = ARROW_GAP): { point: Vec; normal: Vec } {
  // Side anchors land on the side's real connection point (see sidePoint); others where they say.
  const side = CONNECTION_SIDES.find((sd) => sameAnchor(SIDE_ANCHORS[sd], anchor));
  const ap = side ? sidePoint(g, side) : anchorPoint(g, anchor);
  if (g.outline.length < 2) return { point: ap, normal: outwardFromCenter(g, ap) };
  const { point, seg } = nearestOnOutline(ap, g.outline);
  const normal = outwardNormal(g, point, seg);
  return { point: { x: point.x + normal.x * gap, y: point.y + normal.y * gap }, normal };
}

function outwardFromCenter(g: ShapeGeom, p: Vec): Vec {
  const c = boxCenter(g.box);
  const d = dist(p, c);
  return d > 0 ? { x: (p.x - c.x) / d, y: (p.y - c.y) / d } : { x: 1, y: 0 };
}

/**
 * Outward unit normal at `point` on outline segment `seg`. Uses the outline's
 * winding (right for concave shapes); on a vertex, the bisector of both edges.
 */
function outwardNormal(g: ShapeGeom, point: Vec, seg: number): Vec {
  const pts = g.outline;
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % n]!;
    area += p.x * q.y - q.x * p.y;
  }
  const sign = area >= 0 ? 1 : -1;
  const normal = (i: number): Vec | null => {
    const a = pts[((i % n) + n) % n]!;
    const b = pts[(((i + 1) % n) + n) % n]!;
    const len = dist(a, b);
    return len > 0 ? { x: (sign * (b.y - a.y)) / len, y: (-sign * (b.x - a.x)) / len } : null;
  };
  let nv = normal(seg);
  const a = pts[seg]!;
  const b = pts[(seg + 1) % n]!;
  const other = dist(point, a) < 1e-6 ? normal(seg - 1) : dist(point, b) < 1e-6 ? normal(seg + 1) : null;
  if (nv && other) {
    const sx = nv.x + other.x;
    const sy = nv.y + other.y;
    const l = Math.hypot(sx, sy);
    if (l > 1e-6) nv = { x: sx / l, y: sy / l };
  }
  return nv ?? outwardFromCenter(g, point);
}

/** Corners count as this much farther when picking where a new connection attaches: middles win near-ties. */
const CORNER_BIAS = 1.5;

/**
 * Where a new connection attaches for a pointer at `p`: the nearest snap point
 * (side point, edge midpoint, or a vertex if clearly nearer), as an anchor.
 */
export function midpointAnchorNear(g: ShapeGeom, p: Vec): { x: number; y: number } {
  const o = snapOutline(g);
  const sides = CONNECTION_SIDES.map((sd) => sidePoint(g, sd));
  const vertices = isPolygon(o) ? o : [];
  let best = sides[0]!;
  let bestD = Infinity;
  for (const q of snapPoints(g)) {
    const corner = vertices.includes(q) && !sides.some((sp) => dist(sp, q) < 1e-6);
    const d = dist(q, p) * (corner ? CORNER_BIAS : 1);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return anchorForSnap(g, best);
}

/** Anchor for sliding a contact to `p` along the outline; snaps to a snap point within `snap` px. */
export function slideAnchor(g: ShapeGeom, p: Vec, snap: number): { x: number; y: number } {
  const on = nearestOnOutline(p, snapOutline(g)).point;
  const near = nearestOf(snapPoints(g), on);
  if (dist(near, on) <= snap) return anchorForSnap(g, near);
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
 * Bound ends also get `da` / `db`: the outward axis direction there, so elbow
 * routes leave and enter on the attached side.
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
  const ca = ga && bs?.isPrecise ? contactWithNormal(ga, bs.normalizedAnchor) : null;
  const cb = gb && be?.isPrecise ? contactWithNormal(gb, be.normalizedAnchor) : null;
  const pa = ca ? ca.point : ga && bs ? anchorPoint(ga, bs.normalizedAnchor) : a;
  const pb = cb ? cb.point : gb && be ? anchorPoint(gb, be.normalizedAnchor) : b;
  a = pa;
  b = pb;
  const same = !!ga && ga === gb;
  if (ga && bs && !bs.isPrecise && !same) a = clipToOutline(pb, pa, ga.outline);
  if (gb && be && !be.isPrecise && !same) b = clipToOutline(pa, pb, gb.outline);
  const ends: ArrowEnds = { a, b };
  const da = ca ? ca.normal : ga && bs && !same ? legacyNormal(ga, a) : null;
  const db = cb ? cb.normal : gb && be && !same ? legacyNormal(gb, b) : null;
  if (da) ends.da = cardinal(da);
  if (db) ends.db = cardinal(db);
  if (ends.da || ends.db) ends.boxes = { a: ends.da ? ga?.bounds : undefined, b: ends.db ? gb?.bounds : undefined };
  return ends;
}

/** Outward normal where a legacy (clipped) end meets its shape. */
function legacyNormal(g: ShapeGeom, p: Vec): Vec {
  if (g.outline.length < 2) return outwardFromCenter(g, p);
  const { point, seg } = nearestOnOutline(p, g.outline);
  return outwardNormal(g, point, seg);
}

const CURVE_STEPS = 32;

/**
 * Page-space polyline the arrow is drawn along, from `a` to `b`.
 * straight: [a, b]. elbow: right-angle route (see `elbowLayout`): leaves and
 * enters bound sides along `da` / `db`; `bend` shifts the handle's segment.
 * curved: quadratic curve; `bend` is the mid-point offset from the chord (0 = default curve).
 */
export function arrowRoute(kind: ArrowKind | undefined, a: Vec, b: Vec, bend: number, da?: Vec, db?: Vec, boxes?: ElbowBoxes): Vec[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (kind === "elbow") return elbowLayout(a, b, bend, da, db, boxes).route;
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

/** Point the arrowhead at `end` aims from: the nearest route point apart from the tip. */
export function headFrom(route: readonly Vec[], end: "start" | "end"): Vec {
  const n = route.length;
  const tip = end === "end" ? route[n - 1]! : route[0]!;
  for (let k = 1; k < n; k++) {
    const p = route[end === "end" ? n - 1 - k : k]!;
    if (dist(p, tip) > 1e-6) return p;
  }
  return end === "end" ? route[n - 2] ?? tip : route[1] ?? tip;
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

/**
 * Where the arrow's bend handle sits: middle of the elbow's bend segment `seg`
 * (default: the middle one of a 4-point route), else halfway along.
 */
export function bendHandlePoint(route: readonly Vec[], seg = route.length === 4 ? 1 : -1): Vec {
  const p = route[seg];
  const q = route[seg + 1];
  if (seg >= 0 && p && q) return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  return polylineMid(route);
}

/**
 * Props for dragging the bend handle of an arrow from `a` to `b` to page point `p`.
 * Elbow: moves the middle segment. Straight/curved: curves through `p`;
 * dragging back near the chord snaps to straight.
 */
export function bendFromDrag(
  kind: ArrowKind | undefined, a: Vec, b: Vec, p: Vec, da?: Vec, db?: Vec, boxes?: ElbowBoxes,
): { kind: ArrowKind; bend: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (kind === "elbow") {
    // Absolute: offset of `p` from where the bend segment sits at bend 0.
    const { route, seg, axis } = elbowLayout(a, b, 0, da, db, boxes);
    const base = route[seg];
    if (!base) return { kind, bend: 0 };
    return { kind, bend: axis === "x" ? p.x - base.x : p.y - base.y };
  }
  const len = Math.hypot(dx, dy);
  if (len < 1) return { kind: kind ?? "straight", bend: 0 };
  const bend = (p.x - (a.x + b.x) / 2) * (-dy / len) + (p.y - (a.y + b.y) / 2) * (dx / len);
  if (Math.abs(bend) < 4) return { kind: "straight", bend: 0 };
  return { kind: "curved", bend };
}

/** Segment index of an elbow segment handle id (`seg:<k>`), else null. */
export const segmentOf = (h: string): number | null => (h.startsWith("seg:") ? Number(h.slice(4)) : null);

/** Style a new arrow takes from the session's current styles. */
export type ArrowStyleSource = Pick<ShapeOf<"arrow">["props"], "color" | "dash" | "size" | "arrowheadStart" | "arrowheadEnd"> & { kind: ArrowKind };

/**
 * Props for a new arrow from its own origin to `end` (relative to the arrow's x,y).
 * The one place the web app builds new-arrow props, so style defaults plug in here.
 */
export function newArrowProps(styles: ArrowStyleSource, end: Vec): ShapeOf<"arrow">["props"] {
  return {
    start: { x: 0, y: 0 }, end: { x: end.x, y: end.y }, bend: 0,
    color: styles.color, dash: styles.dash, size: styles.size, kind: styles.kind,
    arrowheadStart: styles.arrowheadStart, arrowheadEnd: styles.arrowheadEnd, text: "",
  };
}
