/** Flow play-through overlay: lit arrows, the travelling dot and pulsing shapes. Screen space. */
import type { Hop, ShapeRecord } from "@open-board/schema";
import type { Box, Vec } from "./camera";
import { boxCorners, boxesIntersect } from "./geom";
import type { FlowPlayer } from "./flowPlay";
import { polylineAt, polylinePrefix } from "./polyline";
import type { ShapeGeom } from "./shapes";
import { ACCENT, HANDLE_FILL, STROKE_WIDTH, type SizeName } from "./theme";

export interface FlowDrawDeps {
  /** undefined when gone or hidden. */
  shape(id: string): ShapeRecord | undefined;
  geom(s: ShapeRecord): ShapeGeom;
  contactGeom(s: ShapeRecord): ShapeGeom;
  /** toId of the arrow's start-terminal binding. */
  startNode(arrowId: string): string | undefined;
  toS(p: Vec): Vec;
  zoom: number;
  /** Page-space viewport. */
  viewport: Box;
  /** Ids of shapes whose bounds meet the viewport (spatial index). */
  inView(): Iterable<string>;
}

/** Most hops / nodes drawn per frame (current step first). */
export const FLOW_DRAW_CAP = 500;

type Kind = "arrow" | "back" | "dead";

export function drawFlowOverlay(ctx: CanvasRenderingContext2D, p: FlowPlayer, d: FlowDrawDeps): void {
  const f = p.frame();
  if (f.alpha <= 0) return;
  const cur = p.current();
  const curStarted = f.step === 0 || f.travel >= 1;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Hops: current step first so the cap never drops what is animating.
  const hops: Array<{ h: Hop; kind: Kind; current: boolean }> = [];
  const push = (step: number, current: boolean) => {
    const s = p.order.steps[step];
    if (!s) return;
    for (const h of s.arrows) hops.push({ h, kind: "arrow", current });
    for (const h of s.backArrows) hops.push({ h, kind: "back", current });
    for (const h of s.deadEnds) hops.push({ h, kind: "dead", current });
  };
  push(f.step, true);
  for (let i = f.step - 1; i >= 1 && hops.length < FLOW_DRAW_CAP; i--) push(i, false);

  let drawn = 0;
  for (const { h, kind, current } of hops) {
    if (drawn >= FLOW_DRAW_CAP) break;
    const a = d.shape(h.arrow);
    if (!a) continue;
    const g = d.geom(a);
    if (!boxesIntersect(g.bounds, d.viewport)) continue;
    drawn++;
    let route = g.path ?? g.outline;
    if (h.from !== h.to && h.from !== d.startNode(h.arrow)) route = [...route].reverse();
    const t = current ? f.travel : 1;
    const pts = (t < 1 ? polylinePrefix(route, t) : route).map(d.toS);
    const size = ((a.props as { size?: SizeName }).size ?? "m") as SizeName;
    ctx.lineWidth = Math.max(3, (STROKE_WIDTH[size] ?? 3.5) * d.zoom + 2);
    ctx.strokeStyle = ACCENT;
    ctx.globalAlpha = (kind === "back" ? 0.6 : 0.9) * f.alpha;
    ctx.setLineDash(kind === "back" ? [6, 4] : []);
    line(ctx, pts);
    ctx.setLineDash([]);
    const tip = pts[pts.length - 1];
    if (kind === "dead" && t >= 1 && tip) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (current && t < 1 && t > 0) {
      const dot = d.toS(polylineAt(route, t));
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = ACCENT;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = HANDLE_FILL;
      ctx.stroke();
    }
  }

  // Nodes: current step (once its arrows arrive) first, then everything reached before.
  // A big flow walks only the lit shapes on screen, not every lit shape.
  const curNodes = new Set(cur.nodes);
  const lit = p.lit().nodes;
  const order: string[] = [];
  if (lit.size <= FLOW_DRAW_CAP) {
    if (curStarted) order.push(...cur.nodes);
    for (const id of lit) if (!curNodes.has(id)) order.push(id);
  } else {
    const rest: string[] = [];
    for (const id of d.inView()) {
      if (!lit.has(id)) continue;
      if (!curNodes.has(id)) rest.push(id);
      else if (curStarted) order.push(id);
    }
    order.push(...rest);
  }
  let nodes = 0;
  for (const id of order) {
    if (nodes >= FLOW_DRAW_CAP) break;
    const s = d.shape(id);
    if (!s) continue;
    const g = d.geom(s);
    if (!boxesIntersect(g.bounds, d.viewport)) continue;
    nodes++;
    const pts = (g.closed ? d.contactGeom(s).outline : boxCorners(g.bounds)).map(d.toS);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.9 * f.alpha;
    line(ctx, pts, true);
    if (curNodes.has(id) && f.pulse < 1) {
      ctx.lineWidth = 2.5 + 8 * (1 - f.pulse);
      ctx.globalAlpha = 0.35 * (1 - f.pulse) * f.alpha;
      line(ctx, pts, true);
    }
  }
  ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, pts: readonly Vec[], closed = false) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  if (closed) ctx.closePath();
  ctx.stroke();
}
