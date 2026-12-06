import { MAX_PLAN_LINKS, MAX_PLAN_SHAPES, NAME_MAX } from "./consts";
import type { Diagnostic, Plan, PlanShape } from "./types";

/** Estimated height of an auto-sized text shape. */
export const TEXT_H = 28;

const err = (message: string): Diagnostic => ({ start: 0, end: 0, message });
const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);

/** Size of a plan shape's box (arrows: their start/end extent). */
export function shapeSize(s: PlanShape): { w: number; h: number; dx: number; dy: number } {
  const p = s.props;
  if (s.type === "arrow") {
    const a = p.start as { x: number; y: number }, b = p.end as { x: number; y: number };
    return { dx: Math.min(a.x, b.x), dy: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  }
  const w = Number(p.w ?? 0);
  const h = s.type === "text" ? Number(p.h ?? TEXT_H) : Number(p.h ?? 0);
  return { dx: 0, dy: 0, w, h };
}

/** Bounds of shapes laid out from (0,0); builders lay out from 0 so this is the max extent. */
export function planBounds(shapes: readonly PlanShape[]): { w: number; h: number } {
  let w = 1, h = 1;
  for (const s of shapes) {
    const z = shapeSize(s);
    w = Math.max(w, s.x + z.dx + z.w);
    h = Math.max(h, s.y + z.dy + z.h);
  }
  return { w, h };
}

/** Moves every shape so the plan's top-left is (0,0), and sets bounds. */
export function normalizePlan(plan: Omit<Plan, "bounds">): Plan {
  let x0 = Infinity, y0 = Infinity;
  for (const s of plan.shapes) {
    const z = shapeSize(s);
    x0 = Math.min(x0, s.x + z.dx);
    y0 = Math.min(y0, s.y + z.dy);
  }
  if (!Number.isFinite(x0)) x0 = y0 = 0;
  const shapes = plan.shapes.map((s) => ({ ...s, x: s.x - x0, y: s.y - y0 }));
  return { ...plan, shapes, bounds: planBounds(shapes) };
}

/** Trimmed frame name, cut to NAME_MAX. */
export function frameName(s: string): string {
  return s.trim().slice(0, NAME_MAX);
}

/** Structural checks: a failure is a builder bug or a cap. Errors have span {0,0}. */
export function checkPlan(plan: Plan): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (plan.shapes.length > MAX_PLAN_SHAPES) out.push(err(`too many shapes (${plan.shapes.length}, max ${MAX_PLAN_SHAPES})`));
  if (plan.links.length > MAX_PLAN_LINKS) out.push(err(`too many links (${plan.links.length}, max ${MAX_PLAN_LINKS})`));
  const seen = new Map<string, PlanShape>();
  for (const s of plan.shapes) {
    if (seen.has(s.ref)) out.push(err(`duplicate ref ${s.ref}`));
    if (s.parent !== undefined && seen.get(s.parent)?.type !== "frame") out.push(err(`${s.ref}: parent ${s.parent} is not an earlier frame`));
    if (!finite(s.x) || !finite(s.y)) out.push(err(`${s.ref}: bad position`));
    for (const k of ["w", "h"]) if (k in s.props && !(finite(s.props[k]) && (s.props[k] as number) > 0)) out.push(err(`${s.ref}: bad ${k}`));
    if (s.type !== "arrow" && s.type !== "text" && !("w" in s.props && "h" in s.props)) out.push(err(`${s.ref}: missing size`));
    if (s.type === "text" && !("w" in s.props)) out.push(err(`${s.ref}: missing width`));
    if (s.type === "arrow" && !(s.props.start && s.props.end)) out.push(err(`${s.ref}: missing arrow ends`));
    seen.set(s.ref, s);
  }
  for (const l of plan.links) {
    for (const end of [l.from, l.to]) {
      const s = seen.get(end);
      if (!s) out.push(err(`link end ${end} does not exist`));
      else if (s.type === "frame" || s.type === "arrow") out.push(err(`link end ${end} can't be a ${s.type}`));
    }
  }
  if (!(finite(plan.bounds.w) && finite(plan.bounds.h) && plan.bounds.w > 0 && plan.bounds.h > 0)) out.push(err("bad bounds"));
  for (const r of plan.select) if (!seen.has(r)) out.push(err(`selected ref ${r} does not exist`));
  return out;
}
