import { DEFAULT_PAGE_ID, ShapeRecord } from "../index";
import { planCommand } from "./run";
import type { Plan, PlanShape } from "./types";

/** Test helper: run a line and return its plan, failing loudly on errors. */
export function planOf(line: string): Plan & { warnings: string[] } {
  const r = planCommand(line);
  if (!r.ok) throw new Error(`${line}: ${r.errors.map((e) => e.message).join("; ")}`);
  return { ...r.plan, warnings: r.warnings.map((w) => w.message) };
}

export const byRef = (plan: Plan, ref: string): PlanShape => {
  const s = plan.shapes.find((x) => x.ref === ref);
  if (!s) throw new Error(`no ${ref}`);
  return s;
};

export const box = (s: PlanShape) => ({ x: s.x, y: s.y, w: Number(s.props.w), h: Number(s.props.h ?? 28) });

export const inside = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

export const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const DEFAULTS: Record<string, Record<string, unknown>> = {
  sticky: { color: "yellow", size: "m", align: "middle", text: "" },
  text: { color: "black", size: "m", align: "start", autoSize: true, text: "" },
  geo: { geo: "rectangle", color: "black", fill: "none", dash: "solid", size: "m", align: "middle", text: "" },
  frame: { name: "" },
  arrow: { bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
};

/** Fill fixed defaults and parse as a ShapeRecord (throws if invalid). */
export function toRecord(s: PlanShape, i: number) {
  return ShapeRecord.parse({
    id: `shape:test${String(i).padStart(4, "0")}`, parentId: DEFAULT_PAGE_ID, index: `a${i}`,
    x: s.x, y: s.y, rotation: 0, opacity: 1, isLocked: false, meta: {}, type: s.type,
    props: { ...DEFAULTS[s.type], ...s.props },
  });
}
