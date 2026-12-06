/**
 * Rotate and flip (right-click menu, free rotate). Pure patch builders: the editor
 * writes the patches in one undo step. Frames and locked shapes never turn.
 */
import type { BindingRecord, ShapeRecord } from "@open-board/schema";
import type { Box, Vec } from "./camera";
import { boundsOfPoints, boxCenter, boxCorners, rotateAround } from "./geom";
import type { ShapeGeom } from "./shapes";
import { lanesFromPage, lanesToPage, mapLanes } from "@open-board/schema";
import type { RecordPatch } from "../store/store";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Keep rotation in [0, 2π); exact 0 / 90° / 45° steps stay exact. */
export function normalizeRotation(r: number): number {
  let out = ((r % TAU) + TAU) % TAU;
  const step = Math.PI / 4;
  const k = Math.round(out / step);
  if (Math.abs(out - k * step) < 1e-9) out = (k * step) % TAU;
  return out;
}

/** Free-rotate snapping: notable angles (every 45°) pull within `slackDeg`; shift locks to 15° steps. */
export function snapAngle(r: number, opts: { fine?: boolean; slackDeg?: number } = {}): number {
  const step = opts.fine ? 15 * DEG : 45 * DEG;
  const k = Math.round(r / step) * step;
  if (opts.fine || Math.abs(r - k) <= (opts.slackDeg ?? 6) * DEG) return k;
  return r;
}

/** Rotation in whole degrees for display (0..359). */
export const toDegrees = (r: number) => Math.round(normalizeRotation(r) / DEG) % 360;

export interface Turnable {
  rec: ShapeRecord;
  geom: ShapeGeom;
}

/** Shapes rotate/flip can change: not frames or embeds (they never rotate), not locked. */
export function canTurn(s: ShapeRecord): boolean {
  return !s.isLocked && s.type !== "frame" && s.type !== "embed" && s.type !== "activity" && s.type !== "joincard";
}

/** Center of the shapes' combined (turned) boxes; one shape turns around its own center. */
export function pivotOf(items: readonly Turnable[]): Vec {
  const pts: Vec[] = [];
  for (const { rec, geom } of items) pts.push(...(rec.type === "arrow" ? geom.outline : boxCorners(geom.box, geom.rotation)));
  return boxCenter(boundsOfPoints(pts));
}

function arrowPatch(a: Vec, b: Vec): RecordPatch {
  return { x: a.x, y: a.y, props: { start: { x: 0, y: 0 }, end: { x: b.x - a.x, y: b.y - a.y } } };
}

/**
 * Turn each shape by `delta` radians around `pivot`. Each shape keeps its own
 * rotation plus delta; centers swing around the pivot.
 */
export function rotatePatches(items: readonly Turnable[], delta: number, pivot: Vec): Array<[string, RecordPatch]> {
  const out: Array<[string, RecordPatch]> = [];
  for (const { rec, geom } of items) {
    if (rec.type === "arrow") {
      const [a, b] = geom.outline as [Vec, Vec];
      const patch = arrowPatch(rotateAround(a, pivot, delta), rotateAround(b, pivot, delta));
      // A hand-edited elbow route doesn't survive a turn: back to automatic.
      if (rec.props.route) patch.props!.route = undefined;
      out.push([rec.id, patch]);
      continue;
    }
    const c = boxCenter(geom.box);
    const nc = rotateAround(c, pivot, delta);
    out.push([rec.id, { x: rec.x + nc.x - c.x, y: rec.y + nc.y - c.y, rotation: normalizeRotation(rec.rotation + delta) }]);
  }
  return out;
}

/** Set every shape's own rotation to `r` (centers stay put). */
export function setRotationPatches(items: readonly Turnable[], r: number): Array<[string, RecordPatch]> {
  const out: Array<[string, RecordPatch]> = [];
  for (const { rec } of items) if (rec.type !== "arrow") out.push([rec.id, { rotation: normalizeRotation(r) }]);
  return out;
}

export type FlipAxis = "horizontal" | "vertical";

/**
 * Mirror shapes across the pivot's vertical (horizontal flip) or horizontal line.
 * Geo shapes and icons mirror their drawing (flipX / flipY); pen strokes mirror
 * their points; arrows mirror their ends and bend; text is never mirrored.
 * Arrow ends bound to flipped shapes keep pointing at the same spot.
 */
export function flipPatches(
  items: readonly Turnable[], axis: FlipAxis, pivot: Vec, bindings: readonly BindingRecord[],
): Array<[string, RecordPatch]> {
  const h = axis === "horizontal";
  const mirror = (p: Vec): Vec => (h ? { x: 2 * pivot.x - p.x, y: p.y } : { x: p.x, y: 2 * pivot.y - p.y });
  const out: Array<[string, RecordPatch]> = [];
  const flipped = new Set<string>();
  for (const { rec, geom } of items) {
    if (rec.type === "arrow") {
      const [a, b] = geom.outline as [Vec, Vec];
      const patch = arrowPatch(mirror(a), mirror(b));
      const bend = flippedBend(rec, geom, a, b, h);
      if (bend !== rec.props.bend) patch.props!.bend = bend;
      if (rec.props.route) {
        // Mirror a hand-edited route's lanes (page space), relative to the new origin.
        const abs = lanesToPage(rec.props.route, { x: rec.x, y: rec.y });
        const m = mapLanes(abs, (x) => mirror({ x, y: 0 }).x, (y) => mirror({ x: 0, y }).y);
        const o = mirror(a);
        patch.props!.route = lanesFromPage(m, o);
      }
      out.push([rec.id, patch]);
      continue;
    }
    flipped.add(rec.id);
    const box: Box = geom.box;
    const c = boxCenter(box);
    const nc = mirror(c);
    const patch: RecordPatch = { x: rec.x + nc.x - c.x, y: rec.y + nc.y - c.y };
    if (rec.rotation) patch.rotation = normalizeRotation(-rec.rotation);
    if (rec.type === "geo" || rec.type === "icon") {
      const key = h ? "flipX" : "flipY";
      // undefined clears the key, so unflipped records stay as they were.
      patch.props = { [key]: rec.props[key] ? undefined : true };
    } else if (rec.type === "draw") {
      patch.props = {
        points: rec.props.points.map(([px, py, pr]) =>
          h ? [2 * (c.x - rec.x) - px, py, pr] : [px, 2 * (c.y - rec.y) - py, pr]),
      };
    }
    out.push([rec.id, patch]);
  }
  for (const b of bindings) {
    if (!flipped.has(b.toId)) continue;
    const a = b.normalizedAnchor;
    out.push([b.id, { normalizedAnchor: h ? { x: 1 - a.x, y: a.y } : { x: a.x, y: 1 - a.y } }]);
  }
  return out;
}

/** An arrow's bend after a mirror: curves and the matching elbow leg swap sides. */
function flippedBend(rec: Extract<ShapeRecord, { type: "arrow" }>, geom: ShapeGeom, a: Vec, b: Vec, horizontal: boolean): number {
  const { kind, bend } = rec.props;
  const dx = b.x - a.x, dy = b.y - a.y;
  if (kind === "curved") {
    // bend 0 means "default curve" (a quarter of the length); write it out so it can flip.
    return -(bend !== 0 ? bend : Math.hypot(dx, dy) * 0.25);
  }
  if (kind === "elbow") {
    // bend is a page offset of the handle's segment: a mirror across its axis negates it.
    const axis = geom.bendAxis ?? (Math.abs(dx) >= Math.abs(dy) ? "x" : "y");
    return (axis === "x") === horizontal ? -bend : bend;
  }
  return bend;
}
