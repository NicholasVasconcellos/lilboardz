/**
 * Auto-layout along arrows: which arrows link two layout units, and which of their
 * ends to re-point at the flow sides afterwards. Shared by the app (Auto-layout) and
 * the MCP server (organize op 'layout'), so both pick the same arrows and anchors.
 *
 * Pure: no DOM, no Yjs. Several bindings on one terminal: the lowest binding id wins
 * (arrowEndsMap), on both sides.
 */
import { arrowEndsMap } from "./graph";
import { flowSides, type LayoutDirection, type LayoutEdge, type LayoutSide } from "./layout";

type Anchor = { x: number; y: number };
export interface LayoutBinding {
  id: string;
  fromId: string;
  toId: string;
  terminal: "start" | "end";
  normalizedAnchor: Anchor;
  isPrecise: boolean;
}
export interface LayoutArrow<A, B extends LayoutBinding> { arrow: A; from: string; to: string; start: B; end: B }

/** Kept equal to SIDE_ANCHORS (asserted in layoutArrows.test.ts; not imported to avoid a runtime cycle). */
export const LAYOUT_SIDE_ANCHORS: Readonly<Record<LayoutSide, Anchor>> = {
  top: { x: 0.5, y: 0 },
  right: { x: 1, y: 0.5 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
};
const SIDE_VALUES = Object.values(LAYOUT_SIDE_ANCHORS);

/** True if `a` is (within 1e-6) one of the four side midpoints. */
export const onSideMidpoint = (a: Anchor): boolean =>
  SIDE_VALUES.some((v) => Math.abs(v.x - a.x) < 1e-6 && Math.abs(v.y - a.y) < 1e-6);

/**
 * Arrows bound at both ends to two different units. `owner`: unit of a bound shape
 * (undefined = not in the layout). `arrowOf`: the arrow record, undefined to skip it
 * (missing, not an arrow, hidden).
 */
export function layoutArrows<A, B extends LayoutBinding>(
  bindings: Iterable<B>, owner: (shapeId: string) => string | undefined, arrowOf: (id: string) => A | undefined,
): { edges: LayoutEdge[]; arrows: LayoutArrow<A, B>[] } {
  const edges: LayoutEdge[] = [];
  const arrows: LayoutArrow<A, B>[] = [];
  for (const [arrowId, { start, end }] of arrowEndsMap(bindings)) {
    if (!start || !end) continue;
    const arrow = arrowOf(arrowId);
    if (arrow === undefined) continue;
    const from = owner(start.toId), to = owner(end.toId);
    if (!from || !to || from === to) continue;
    edges.push({ from, to });
    arrows.push({ arrow, from, to, start, end });
  }
  return { edges, arrows };
}

/**
 * Anchors to change after a layout: for each arrow that now runs forward (its head's
 * unit ranks after its tail's), a precise end sitting on a side midpoint moves to the
 * flow side (out at the start, in at the end). Ends placed anywhere else stay put.
 * Leave locked arrows out of `arrows`.
 */
export function layoutArrowPlan<B extends LayoutBinding>(
  arrows: ReadonlyArray<{ from: string; to: string; start: B; end: B }>,
  ranks: ReadonlyMap<string, number>, direction: LayoutDirection,
): Array<{ binding: B; anchor: Anchor }> {
  const sides = flowSides(direction);
  const out: Array<{ binding: B; anchor: Anchor }> = [];
  for (const { from, to, start, end } of arrows) {
    if ((ranks.get(to) ?? 0) <= (ranks.get(from) ?? 0)) continue;
    for (const [b, side] of [[start, sides.out], [end, sides.in]] as const) {
      const want = LAYOUT_SIDE_ANCHORS[side];
      if (!b.isPrecise || !onSideMidpoint(b.normalizedAnchor)) continue;
      if (b.normalizedAnchor.x === want.x && b.normalizedAnchor.y === want.y) continue;
      out.push({ binding: b, anchor: { x: want.x, y: want.y } });
    }
  }
  return out;
}
