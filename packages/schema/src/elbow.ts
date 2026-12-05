/**
 * Elbow (right-angle) arrow routing. Pure geometry, shared by the app (drawing)
 * and the MCP server (flip keeps the bend on the right side).
 *
 * An end bound to a shape has an outward direction (`da` / `db`, a unit axis
 * vector): the route leaves `a` along `da` and enters `b` against `db`, so an
 * arrow attached to a shape's top goes up first. Free ends have no direction.
 */

export interface Pt {
  x: number;
  y: number;
}

/** Minimum straight run out of a bound side before the first turn. */
export const ELBOW_STUB = 16;

/** Page box (axis-aligned) of a bound shape, so routes can go around it. */
export interface ElbowBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bound shapes' boxes, for the start (`a`) and end (`b`). */
export interface ElbowBoxes {
  a?: ElbowBox;
  b?: ElbowBox;
}

export interface ElbowLayout {
  route: Pt[];
  /** Index of the segment the bend handle moves (route[seg]..route[seg+1]); -1 if none. */
  seg: number;
  /** Coordinate that `bend` shifts on that segment: "x" moves a vertical segment sideways. */
  axis: "x" | "y";
}

/** Snap a direction to the nearest axis, as a unit vector. */
export function cardinal(n: Pt): Pt {
  return Math.abs(n.x) >= Math.abs(n.y) ? { x: Math.sign(n.x) || 1, y: 0 } : { x: 0, y: Math.sign(n.y) || 1 };
}

/**
 * Outward axis direction of a box-normalized anchor on a `w`×`h` shape rotated
 * by `rotation` (radians): toward the nearest side, measured in page px.
 */
export function anchorDirection(anchor: Pt, rotation = 0, w = 1, h = 1): Pt {
  const dx = Math.min(anchor.x, 1 - anchor.x) * w;
  const dy = Math.min(anchor.y, 1 - anchor.y) * h;
  const n = dx <= dy ? { x: anchor.x < 0.5 ? -1 : 1, y: 0 } : { x: 0, y: anchor.y < 0.5 ? -1 : 1 };
  if (!rotation) return n;
  const c = Math.cos(rotation), s = Math.sin(rotation);
  return cardinal({ x: n.x * c - n.y * s, y: n.x * s + n.y * c });
}

const swap = (p: Pt): Pt => ({ x: p.y, y: p.x });
const swapBox = (b?: ElbowBox): ElbowBox | undefined => b && { x: b.y, y: b.x, w: b.h, h: b.w };
const P = (x: number, y: number): Pt => ({ x, y });

/**
 * Right-angle route from `a` to `b`. `bend` shifts the handle's segment (page px).
 * Without directions: dominant axis first, `bend` moves the middle segment.
 */
export function elbowLayout(a: Pt, b: Pt, bend: number, da?: Pt, db?: Pt, boxes: ElbowBoxes = {}): ElbowLayout {
  if (!da && !db) {
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) return { route: [a, b], seg: -1, axis: "x" };
    if (Math.abs(dx) >= Math.abs(dy)) {
      const mx = a.x + dx / 2 + bend;
      return { route: [a, P(mx, a.y), P(mx, b.y), b], seg: 1, axis: "x" };
    }
    const my = a.y + dy / 2 + bend;
    return { route: [a, P(a.x, my), P(b.x, my), b], seg: 1, axis: "y" };
  }
  if (!da) {
    // Only the end is bound: route from it, then reverse.
    const r = elbowLayout(b, a, bend, db, undefined, { a: boxes.b, b: boxes.a });
    return { route: r.route.reverse(), seg: r.seg < 0 ? -1 : r.route.length - 2 - r.seg, axis: r.axis };
  }
  if (da.x === 0) {
    // Vertical start: solve with axes swapped.
    const r = elbowLayout(swap(a), swap(b), bend, swap(da), db && swap(db), { a: swapBox(boxes.a), b: swapBox(boxes.b) });
    return { route: r.route.map(swap), seg: r.seg, axis: r.axis === "x" ? "y" : "x" };
  }
  return horizontalStart(a, b, bend, da.x, db, boxes);
}

/** Does a horizontal run at height `y` pass through `box` (with a stub of clearance)? */
const blocks = (box: ElbowBox | undefined, y: number) => !!box && y > box.y - ELBOW_STUB / 2 && y < box.y + box.h + ELBOW_STUB / 2;

/**
 * A height clear of the given boxes, nearest `y`: the gap between two stacked
 * boxes if there is one (even a narrow one), else just above or below them all.
 */
function clearY(y: number, boxes: Array<ElbowBox | undefined>): number {
  const bs = boxes.filter((b): b is ElbowBox => !!b);
  if (!bs.some((b) => blocks(b, y))) return y;
  const inside = (v: number) => bs.some((b) => v > b.y && v < b.y + b.h);
  let gap: number | null = null;
  for (const p of bs) for (const q of bs) {
    const g = (p.y + p.h + q.y) / 2;
    if (p !== q && p.y + p.h <= q.y && !inside(g) && (gap === null || Math.abs(g - y) < Math.abs(gap - y))) gap = g;
  }
  if (gap !== null) return gap;
  const top = Math.min(...bs.map((b) => b.y)) - ELBOW_STUB;
  const bottom = Math.max(...bs.map((b) => b.y + b.h)) + ELBOW_STUB;
  return y - top <= bottom - y ? top : bottom;
}

/** `a` leaves horizontally in direction `s` (±1). */
function horizontalStart(a: Pt, b: Pt, bend: number, s: number, db: Pt | undefined, boxes: ElbowBoxes): ElbowLayout {
  const S = ELBOW_STUB;
  const px = a.x + s * S;
  /** Keep x at least a stub out from `a`. */
  const outA = (x: number) => (s > 0 ? Math.max(x, px) : Math.min(x, px));
  const z = (mx: number): ElbowLayout => ({ route: [a, P(mx, a.y), P(mx, b.y), b], seg: 1, axis: "x" });

  if (!db) {
    const ahead = (b.x - a.x) * s;
    return z(outA(ahead >= 2 * S ? (a.x + b.x) / 2 + bend : px + bend));
  }
  if (db.y === 0) {
    const t = db.x;
    if (t === -s) {
      // Ends face each other along x.
      if ((b.x - a.x) * s >= 2 * S) {
        const qx = b.x + t * S;
        const lo = Math.min(px, qx), hi = Math.max(px, qx);
        return z(Math.min(hi, Math.max(lo, (a.x + b.x) / 2 + bend)));
      }
      // `b` is behind `a`: out, across (clear of both shapes), back in.
      const qx = b.x + t * S;
      const m = clearY((a.y + b.y) / 2, [boxes.a, boxes.b]) + bend;
      return { route: [a, P(px, a.y), P(px, m), P(qx, m), P(qx, b.y), b], seg: 2, axis: "y" };
    }
    // Both face the same way: a U around the farther end.
    const ext = s > 0 ? Math.max(a.x, b.x) + S : Math.min(a.x, b.x) - S;
    const aFar = (a.x - b.x) * s >= 0;
    // The nearer end's run back from `ext` would cross the farther end's shape: go around it.
    const farBox = aFar ? boxes.a : boxes.b;
    const near = aFar ? b : a;
    // Crosses only if the nearer end starts inside the far shape's outer edge.
    const inside = !!farBox && (s > 0 ? near.x < farBox.x + farBox.w : near.x > farBox.x);
    if (inside && blocks(farBox, near.y)) {
      const m = clearY(near.y, [farBox]) + bend;
      if (aFar) {
        const qx = b.x + s * S;
        return { route: [a, P(ext, a.y), P(ext, m), P(qx, m), P(qx, b.y), b], seg: 2, axis: "y" };
      }
      return { route: [a, P(px, a.y), P(px, m), P(ext, m), P(ext, b.y), b], seg: 2, axis: "y" };
    }
    return z(s > 0 ? Math.max(ext, ext + bend) : Math.min(ext, ext + bend));
  }
  // Perpendicular: `b` faces up or down (u = ±1).
  const u = db.y;
  if ((b.x - a.x) * s >= S && (a.y - b.y) * u >= S) return { route: [a, P(b.x, a.y), b], seg: -1, axis: "x" };
  const qy = b.y + u * S;
  const mx = outA(px + bend);
  return { route: [a, P(mx, a.y), P(mx, qy), P(b.x, qy), b], seg: 1, axis: "x" };
}
