/**
 * "+" on a loose arrow end (plan 10): where a new shape goes so the arrow ends on it.
 * Pure geometry, shared by the app (arrow "+" and Mod+Enter) and the MCP server
 * (add_shape_at_arrow_end), so both pick the same side and box.
 */
import { cardinal, elbowLayout, type ElbowBoxes, type Pt } from "./elbow";
import type { ConnectionSide } from "./index";
import { PLACE_GAP, placeNext, placeReach, type PlaceBox } from "./placement";

export type ArrowTerminal = "start" | "end";

/**
 * Point the route reaches `terminal`'s tip from. `a`/`b` are the resolved page ends.
 * straight: the other end. elbow: the last route corner before the tip. curved: the
 * curve's control point (the tangent at the tip points at it).
 */
export function arrowEndAim(
  kind: "straight" | "elbow" | "curved" | undefined, a: Pt, b: Pt, bend: number,
  terminal: ArrowTerminal, da?: Pt, db?: Pt, boxes?: ElbowBoxes,
): Pt {
  const other = terminal === "end" ? a : b;
  if (kind === "elbow") return routeAim(elbowLayout(a, b, bend, da, db, boxes).route, terminal);
  if (kind === "curved") {
    // Keep in sync with arrowRoute (apps/web/src/app/engine/arrows.ts): same control point.
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return other;
    const off = bend !== 0 ? bend : len * 0.25;
    return { x: (a.x + b.x) / 2 + (-dy / len) * off * 2, y: (a.y + b.y) / 2 + (dx / len) * off * 2 };
  }
  return other;
}

/**
 * Point a drawn route (page points, start to end) reaches `terminal`'s tip from: the
 * nearest route point apart from the tip. Same rule as the app's headFrom
 * (apps/web/src/app/engine/arrows.ts). Use it for a hand-edited elbow route.
 */
export function routeAim(route: readonly Pt[], terminal: ArrowTerminal): Pt {
  const n = route.length;
  const tip = terminal === "end" ? route[n - 1]! : route[0]!;
  for (let k = 1; k < n; k++) {
    const p = route[terminal === "end" ? n - 1 - k : k]!;
    if (Math.hypot(p.x - tip.x, p.y - tip.y) > 1e-6) return p;
  }
  return terminal === "end" ? route[0]! : route[n - 1]!;
}

/** Side the arrow travels toward at its tip. Degenerate (aim == tip): "right" for end, "left" for start. */
export function arrowEndSide(aim: Pt, tip: Pt, terminal: ArrowTerminal = "end"): ConnectionSide {
  const dx = tip.x - aim.x, dy = tip.y - aim.y;
  if (Math.hypot(dx, dy) < 1e-9) return terminal === "end" ? "right" : "left";
  const d = cardinal({ x: dx, y: dy });
  if (d.x > 0) return "right";
  if (d.x < 0) return "left";
  return d.y > 0 ? "bottom" : "top";
}

/** Box of `size` whose side facing the arrow (the opposite of `side`) has its midpoint on `tip`. */
export function boxAtArrowEnd(tip: Pt, side: ConnectionSide, size: { w: number; h: number }): PlaceBox {
  const { w, h } = size;
  switch (side) {
    case "right": return { x: tip.x, y: tip.y - h / 2, w, h };
    case "left": return { x: tip.x - w, y: tip.y - h / 2, w, h };
    case "bottom": return { x: tip.x - w / 2, y: tip.y, w, h };
    case "top": return { x: tip.x - w / 2, y: tip.y - h, w, h };
  }
}

/** Source box to hand to placeNext (chain) so its first candidate is `first`. */
export function sourceBoxFor(first: PlaceBox, side: ConnectionSide, gap: number): PlaceBox {
  const sx = first.w + gap, sy = first.h + gap;
  switch (side) {
    case "right": return { ...first, x: first.x - sx };
    case "left": return { ...first, x: first.x + sx };
    case "bottom": return { ...first, y: first.y - sy };
    case "top": return { ...first, y: first.y + sy };
  }
}

/** Midpoint of `box`'s `side`. */
export function sideMidpoint(box: PlaceBox, side: ConnectionSide): Pt {
  switch (side) {
    case "right": return { x: box.x + box.w, y: box.y + box.h / 2 };
    case "left": return { x: box.x, y: box.y + box.h / 2 };
    case "bottom": return { x: box.x + box.w / 2, y: box.y + box.h };
    case "top": return { x: box.x + box.w / 2, y: box.y };
  }
}

/**
 * Box for a shape added at an arrow tip: its facing side's midpoint on the tip, or pushed further
 * along `side` (placeNext chain steps) when that spot is taken. `occupied`: boxes that block.
 */
export function arrowEndBox(tip: Pt, side: ConnectionSide, size: { w: number; h: number }, occupied: readonly PlaceBox[]): PlaceBox {
  return placeNext(sourceBoxFor(boxAtArrowEnd(tip, side, size), side, PLACE_GAP), side, occupied);
}

/** Bounding box of every spot arrowEndBox can return, for one spatial query. */
export function arrowEndReach(tip: Pt, side: ConnectionSide, size: { w: number; h: number }): PlaceBox {
  return placeReach(sourceBoxFor(boxAtArrowEnd(tip, side, size), side, PLACE_GAP), side);
}
