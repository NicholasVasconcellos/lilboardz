import type { BindingRecord, ShapeOf } from "@open-board/schema";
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
