import { describe, expect, it, vi } from "vitest";
import type { FlowOrder, ShapeRecord } from "@open-board/schema";
import { FLOW_DRAW_CAP, drawFlowOverlay, type FlowDrawDeps } from "./flowDraw";
import { FlowPlayer } from "./flowPlay";
import type { ShapeGeom } from "./shapes";

const ctx = new Proxy({}, { get: () => () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;

/** Start node "n0", then one step reaching n1..n{count}. Node i sits at x = i * 200. */
function star(count: number) {
  const nodes = Array.from({ length: count }, (_, i) => `n${i + 1}`);
  const order: FlowOrder = {
    start: ["n0"],
    truncated: false,
    steps: [
      { nodes: ["n0"], arrows: [], backArrows: [], deadEnds: [] },
      { nodes, arrows: [], backArrows: [], deadEnds: [] },
    ],
  };
  const p = new FlowPlayer(order, { reduced: true, now: 0 });
  p.stepBy(1);
  const x = (id: string) => Number(id.slice(1)) * 200;
  const geom = (s: ShapeRecord) => {
    const bounds = { x: s.x, y: 0, w: 100, h: 60 };
    return { bounds, box: bounds, outline: [], closed: false } as unknown as ShapeGeom;
  };
  const shape = vi.fn((id: string) => ({ id, x: x(id), y: 0, props: {} }) as unknown as ShapeRecord);
  const deps = (viewport: { x: number; y: number; w: number; h: number }): FlowDrawDeps => ({
    shape, geom, contactGeom: geom, startNode: () => undefined, toS: (v) => v, zoom: 1, viewport,
    inView: () => [...nodes, "n0"].filter((id) => x(id) + 100 >= viewport.x && x(id) <= viewport.x + viewport.w),
  });
  return { p, shape, deps };
}

describe("drawFlowOverlay", () => {
  it("a big lit flow only looks up the lit shapes in the viewport", () => {
    const { p, shape, deps } = star(5000);
    drawFlowOverlay(ctx, p, deps({ x: 0, y: 0, w: 1000, h: 600 }));
    // n0..n5 meet the viewport; nothing else is looked up.
    expect(shape.mock.calls.length).toBeLessThanOrEqual(6);
    expect(new Set(shape.mock.calls.map((c) => c[0]))).toEqual(new Set(["n0", "n1", "n2", "n3", "n4", "n5"]));
  });

  it("a small flow walks its lit shapes without the viewport query", () => {
    const { p, shape, deps } = star(FLOW_DRAW_CAP - 1);
    const d = deps({ x: 0, y: 0, w: 1000, h: 600 });
    const inView = vi.spyOn(d, "inView");
    drawFlowOverlay(ctx, p, d);
    expect(inView).not.toHaveBeenCalled();
    expect(shape).toHaveBeenCalledTimes(FLOW_DRAW_CAP);
  });
});
