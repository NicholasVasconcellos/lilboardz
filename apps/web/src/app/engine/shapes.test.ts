import { describe, expect, it } from "vitest";
import type { ShapeOf, ShapeRecord } from "@open-board/schema";
import { computeGeom, hitShape, shapeTouchesBox } from "./shapes";
import { resolveArrowEnds } from "./arrows";
import { distToSegment, pointInPolygon, polyIntersectsBox } from "./geom";
import { snapBox } from "./snapping";

const base = { parentId: "page:main", index: "a0", rotation: 0, opacity: 1, isLocked: false, meta: {} };
const geo = (over: Partial<ShapeOf<"geo">["props"]> = {}, extra: Partial<ShapeRecord> = {}): ShapeOf<"geo"> => ({
  ...base, id: "shape:geo0001", type: "geo", x: 0, y: 0,
  props: { w: 100, h: 100, geo: "rectangle", color: "black", fill: "none", dash: "solid", size: "m", align: "middle", text: "", ...over },
  ...(extra as object),
}) as ShapeOf<"geo">;
const noArrow = () => ({ a: { x: 0, y: 0 }, b: { x: 0, y: 0 } });

describe("geometry primitives", () => {
  it("distance to segment", () => {
    expect(distToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(distToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });
  it("point in polygon", () => {
    const tri = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 2, y: 2 }, tri)).toBe(true);
    expect(pointInPolygon({ x: 8, y: 8 }, tri)).toBe(false);
  });
  it("polyline vs box", () => {
    const line = [{ x: -10, y: 5 }, { x: 20, y: 5 }];
    expect(polyIntersectsBox(line, { x: 0, y: 0, w: 10, h: 10 }, false)).toBe(true);
    expect(polyIntersectsBox(line, { x: 0, y: 6, w: 10, h: 10 }, false)).toBe(false);
  });
});

describe("hit-testing", () => {
  it("hits inside and near the edge of a rectangle", () => {
    const s = geo();
    const g = computeGeom(s, noArrow);
    expect(hitShape(s, g, { x: 50, y: 50 }, 4, 1)).toBe(true);
    expect(hitShape(s, g, { x: 103, y: 50 }, 4, 1)).toBe(true);
    expect(hitShape(s, g, { x: 110, y: 50 }, 4, 1)).toBe(false);
  });

  it("respects ellipse and diamond outlines", () => {
    const e = geo({ geo: "ellipse" });
    expect(hitShape(e, computeGeom(e, noArrow), { x: 3, y: 3 }, 1, 1)).toBe(false);
    expect(hitShape(e, computeGeom(e, noArrow), { x: 50, y: 50 }, 1, 1)).toBe(true);
    const d = geo({ geo: "diamond" });
    expect(hitShape(d, computeGeom(d, noArrow), { x: 5, y: 5 }, 1, 1)).toBe(false);
    expect(hitShape(d, computeGeom(d, noArrow), { x: 50, y: 10 }, 1, 1)).toBe(true);
  });

  it("accounts for rotation", () => {
    const s = geo({ w: 200, h: 20 }, { rotation: Math.PI / 2 } as Partial<ShapeRecord>);
    const g = computeGeom(s, noArrow);
    // Rotated 90° around center (100, 10): now spans x 90..110, y -90..110
    expect(hitShape(s, g, { x: 100, y: -80 }, 1, 1)).toBe(true);
    expect(hitShape(s, g, { x: 10, y: 10 }, 1, 1)).toBe(false);
  });

  it("hits arrows near the line only", () => {
    const a: ShapeOf<"arrow"> = {
      ...base, id: "shape:arrow001", type: "arrow", x: 0, y: 0,
      props: { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
    };
    const g = computeGeom(a, (s) => ({ a: { x: s.x + s.props.start.x, y: s.y }, b: { x: s.x + s.props.end.x, y: s.y } }));
    expect(hitShape(a, g, { x: 50, y: 4 }, 4, 1)).toBe(true);
    expect(hitShape(a, g, { x: 50, y: 20 }, 4, 1)).toBe(false);
  });

  it("only hits frames on the border or title, and marquee needs them fully inside", () => {
    const f: ShapeOf<"frame"> = { ...base, id: "shape:frame001", type: "frame", x: 0, y: 0, props: { w: 400, h: 300, name: "Ideas" } };
    const g = computeGeom(f, noArrow);
    expect(hitShape(f, g, { x: 200, y: 150 }, 4, 1)).toBe(false);
    expect(hitShape(f, g, { x: 2, y: 150 }, 4, 1)).toBe(true);
    expect(hitShape(f, g, { x: 5, y: -10 }, 4, 1)).toBe(true);
    expect(shapeTouchesBox(f, g, { x: 100, y: 100, w: 50, h: 50 })).toBe(false);
    expect(shapeTouchesBox(f, g, { x: -10, y: -10, w: 500, h: 500 })).toBe(true);
  });
});

describe("arrow binding", () => {
  it("stops at the target's edge, aimed at its center", () => {
    const target = geo({}, { x: 200, y: 0 } as Partial<ShapeRecord>);
    const tg = computeGeom(target, noArrow);
    const arrow: ShapeOf<"arrow"> = {
      ...base, id: "shape:arrow001", type: "arrow", x: 0, y: 50,
      props: { start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
    };
    const ends = resolveArrowEnds(arrow, [{
      id: "binding:abcdef01", type: "arrow", fromId: arrow.id, toId: target.id, terminal: "end", normalizedAnchor: { x: 0.5, y: 0.5 }, isPrecise: false,
    }], () => tg);
    expect(ends.a).toEqual({ x: 0, y: 50 });
    expect(ends.b.y).toBeCloseTo(50);
    expect(ends.b.x).toBeGreaterThan(190);
    expect(ends.b.x).toBeLessThanOrEqual(200);
  });
});

describe("snapping", () => {
  it("snaps edges within the threshold and reports guides", () => {
    const r = snapBox({ x: 103, y: 500, w: 50, h: 50 }, [{ x: 0, y: 0, w: 100, h: 100 }], 8);
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(0);
    expect(r.guides).toHaveLength(1);
    const none = snapBox({ x: 120, y: 500, w: 50, h: 50 }, [{ x: 0, y: 0, w: 100, h: 100 }], 8);
    expect(none.dx).toBe(0);
    expect(none.guides).toHaveLength(0);
  });
});
