/**
 * Connect shapes with arrows: which sides face each other, which order to chain
 * them in, and which pairs are already linked. Pure geometry, shared by the app
 * (Connect / `L`) and the MCP server (`connect_shapes`, `connect_sequence`).
 */
import type { ConnectionSide } from "./index";
import type { Pt } from "./elbow";

export interface BoxLike { x: number; y: number; w: number; h: number }
/** One connectable thing: a shape, or a group collapsed to its union box. */
export interface ConnectNode { id: string; box: BoxLike; rotation?: number }
/** An arrow already linking two nodes (node ids). */
export interface ExistingLink { arrowId: string; from: string; to: string }
export interface PlannedLink { from: string; to: string; fromSide: ConnectionSide; toSide: ConnectionSide }
export interface ConnectPlan { create: PlannedLink[]; skipped: Array<{ from: string; to: string; existing: string }> }

/** Most nodes one connect run may chain. */
export const MAX_CONNECT_NODES = 100;

export const OPPOSITE_SIDE: Readonly<Record<ConnectionSide, ConnectionSide>> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

function boxCenter(b: BoxLike): Pt {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/** The side of a box (rotated by `rotation` around its center) that faces page point `p`. */
export function facingSide(box: BoxLike, rotation: number, p: Pt): ConnectionSide {
  const c = boxCenter(box);
  const r = -(rotation || 0);
  const dx0 = p.x - c.x, dy0 = p.y - c.y;
  const dx = dx0 * Math.cos(r) - dy0 * Math.sin(r);
  const dy = dx0 * Math.sin(r) + dy0 * Math.cos(r);
  // Compare against the box's aspect so a wide shape faces sideways only when the point is really to its side.
  const nx = box.w > 0 ? dx / box.w : dx, ny = box.h > 0 ? dy / box.h : dy;
  if (Math.abs(nx) >= Math.abs(ny)) return nx >= 0 ? "right" : "left";
  return ny >= 0 ? "bottom" : "top";
}

/** Facing sides for a link a -> b; never the same side on both ends. */
export function facingSides(a: ConnectNode, b: ConnectNode): { from: ConnectionSide; to: ConnectionSide } {
  const from = facingSide(a.box, a.rotation ?? 0, boxCenter(b.box));
  let to = facingSide(b.box, b.rotation ?? 0, boxCenter(a.box));
  if (to === from) to = OPPOSITE_SIDE[from];
  return { from, to };
}

/** Reading order: left-to-right when the nodes spread wider than tall (relative to their size), else top-to-bottom. */
export function orderNodes<T extends ConnectNode>(nodes: readonly T[]): T[] {
  if (nodes.length < 2) return [...nodes];
  const keyed = nodes.map((n) => ({ n, c: boxCenter(n.box) }));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sw = 0, sh = 0;
  for (const { n, c } of keyed) {
    minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
    sw += n.box.w || 1; sh += n.box.h || 1;
  }
  const spreadX = (maxX - minX) / (sw / nodes.length || 1);
  const spreadY = (maxY - minY) / (sh / nodes.length || 1);
  const horizontal = spreadX >= spreadY;
  const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  keyed.sort((p, q) =>
    horizontal
      ? p.c.x - q.c.x || p.c.y - q.c.y || cmpId(p.n.id, q.n.id)
      : p.c.y - q.c.y || p.c.x - q.c.x || cmpId(p.n.id, q.n.id));
  return keyed.map((k) => k.n);
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Chain nodes in the given order, skipping pairs already linked in either direction. */
export function planConnections(ordered: readonly ConnectNode[], existing: readonly ExistingLink[]): ConnectPlan {
  const linked = new Map<string, string>();
  for (const e of existing) if (!linked.has(pairKey(e.from, e.to))) linked.set(pairKey(e.from, e.to), e.arrowId);
  const plan: ConnectPlan = { create: [], skipped: [] };
  for (let i = 0; i + 1 < ordered.length; i++) {
    const a = ordered[i]!, b = ordered[i + 1]!;
    if (a.id === b.id) continue;
    const found = linked.get(pairKey(a.id, b.id));
    if (found !== undefined) {
      plan.skipped.push({ from: a.id, to: b.id, existing: found });
      continue;
    }
    const s = facingSides(a, b);
    plan.create.push({ from: a.id, to: b.id, fromSide: s.from, toSide: s.to });
  }
  return plan;
}
