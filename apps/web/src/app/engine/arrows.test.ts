import { describe, expect, it } from "vitest";
import { elbowLayout, type BindingRecord, type ShapeOf } from "@open-board/schema";
import {
  ARROW_GAP, EDGE_MIDPOINTS, anchorPoint, arrowRoute, bendFromDrag, bendHandlePoint, headFrom, contactPoint, midpointAnchorNear, pageToAnchor,
  newArrowProps, polylineMid, resolveArrowEnds, slideAnchor,
} from "./arrows";
import { boxCorners, distToPolyline, ellipsePolygon, pointInPolygon } from "./geom";
import type { ShapeGeom } from "./shapes";

const a = { x: 0, y: 0 };
const b = { x: 100, y: 40 };

describe("arrowRoute", () => {
  it("straight (and missing kind) is the two ends", () => {
    expect(arrowRoute(undefined, a, b, 0)).toEqual([a, b]);
    expect(arrowRoute("straight", a, b, 0)).toEqual([a, b]);
  });
  it("elbow uses right angles along the dominant axis", () => {
    const r = arrowRoute("elbow", a, b, 0);
    expect(r).toEqual([a, { x: 50, y: 0 }, { x: 50, y: 40 }, b]);
    for (let i = 1; i < r.length; i++) expect(r[i]!.x === r[i - 1]!.x || r[i]!.y === r[i - 1]!.y).toBe(true);
  });
  it("curved starts and ends at the ends and bows off the chord", () => {
    const r = arrowRoute("curved", { x: 0, y: 0 }, { x: 100, y: 0 }, 0);
    expect(r[0]).toEqual({ x: 0, y: 0 });
    expect(r[r.length - 1]!.x).toBeCloseTo(100);
    expect(Math.abs(polylineMid(r).y)).toBeGreaterThan(10);
    const bent = arrowRoute("curved", { x: 0, y: 0 }, { x: 100, y: 0 }, 30);
    expect(bent[16]!.y).toBeCloseTo(30);
  });
});

describe("polylineMid", () => {
  it("finds the halfway point by length", () => {
    expect(polylineMid([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toEqual({ x: 10, y: 0 });
  });
});

describe("bendFromDrag", () => {
  it("curves a straight arrow through the dragged point, snaps back near the chord", () => {
    const r = bendFromDrag("straight", { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 30 });
    expect(r).toEqual({ kind: "curved", bend: 30 });
    const route = arrowRoute(r.kind, { x: 0, y: 0 }, { x: 100, y: 0 }, r.bend);
    expect(route[16]!.y).toBeCloseTo(30);
    expect(bendFromDrag("curved", { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 2 })).toEqual({ kind: "straight", bend: 0 });
  });
  it("slides an elbow's middle segment", () => {
    const r = bendFromDrag("elbow", { x: 0, y: 0 }, { x: 100, y: 40 }, { x: 70, y: 10 });
    expect(r).toEqual({ kind: "elbow", bend: 20 });
    expect(arrowRoute("elbow", { x: 0, y: 0 }, { x: 100, y: 40 }, 20)[1]).toEqual({ x: 70, y: 0 });
  });
});

describe("fixed contact points", () => {
  const rect = (x: number, y: number, w: number, h: number, rotation = 0): ShapeGeom => {
    const box = { x, y, w, h };
    return { box, rotation, outline: boxCorners(box, rotation), closed: true, bounds: box };
  };
  const close = (p: { x: number; y: number }, q: { x: number; y: number }) => {
    expect(p.x).toBeCloseTo(q.x);
    expect(p.y).toBeCloseTo(q.y);
  };
  const binding = (toId: string, terminal: "start" | "end", anchor: { x: number; y: number }, isPrecise = true): BindingRecord => ({
    id: `binding:${terminal}abcdef`, type: "arrow", fromId: "shape:arrow01", toId, terminal, normalizedAnchor: anchor, isPrecise,
  });
  const arrow = { x: 0, y: 0, props: { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } } } as ShapeOf<"arrow">;
  /** A test gap, to check the outward-normal math. */
  const G = 6;

  it("arrow tips touch the edge: no gap by default", () => {
    expect(ARROW_GAP).toBe(0);
    const g = rect(0, 0, 100, 60);
    close(contactPoint(g, EDGE_MIDPOINTS.right), { x: 100, y: 30 });
    close(contactPoint(g, EDGE_MIDPOINTS.top), { x: 50, y: 0 });
    // An explicit gap pushes out along the edge normal.
    close(contactPoint(g, EDGE_MIDPOINTS.left, G), { x: -G, y: 30 });
  });

  it("stays put when the other end moves, and follows its own shape", () => {
    const shapes: Record<string, ShapeGeom> = { "shape:a": rect(0, 0, 100, 60), "shape:b": rect(300, 0, 100, 60) };
    const bs = [binding("shape:a", "start", EDGE_MIDPOINTS.right), binding("shape:b", "end", EDGE_MIDPOINTS.left)];
    const ends1 = resolveArrowEnds(arrow, bs, (id) => shapes[id] ?? null);
    close(ends1.a, { x: 100, y: 30 });
    shapes["shape:b"] = rect(300, 400, 100, 60); // other shape moves far below
    const ends2 = resolveArrowEnds(arrow, bs, (id) => shapes[id] ?? null);
    close(ends2.a, { x: 100, y: 30 }); // contact did not slide to the bottom edge
    close(ends2.b, { x: 300, y: 430 });
    shapes["shape:a"] = rect(50, 20, 200, 100); // move + resize
    close(resolveArrowEnds(arrow, bs, (id) => shapes[id] ?? null).a, { x: 250, y: 70 });
    shapes["shape:a"] = rect(0, 0, 100, 60, Math.PI / 2); // rotate 90°: right side now points down
    close(resolveArrowEnds(arrow, bs, (id) => shapes[id] ?? null).a, { x: 50, y: 80 });
  });

  it("legacy (non-precise) bindings still clip toward the other end", () => {
    const shapes: Record<string, ShapeGeom> = { "shape:a": rect(0, 0, 100, 60), "shape:b": rect(0, 300, 100, 60) };
    const bs = [binding("shape:a", "start", { x: 0.5, y: 0.5 }, false), binding("shape:b", "end", { x: 0.5, y: 0.5 }, false)];
    const { a, b } = resolveArrowEnds(arrow, bs, (id) => shapes[id] ?? null);
    close(a, { x: 50, y: 60 });
    close(b, { x: 50, y: 300 });
  });

  it("projects anchors onto non-rectangular outlines", () => {
    const box = { x: 0, y: 0, w: 100, h: 60 };
    const ellipse: ShapeGeom = { box, rotation: 0, outline: ellipsePolygon(box), closed: true, bounds: box };
    close(contactPoint(ellipse, EDGE_MIDPOINTS.top, 0), { x: 50, y: 0 });
    close(contactPoint(ellipse, EDGE_MIDPOINTS.right, 0), { x: 100, y: 30 });
    const diamond: ShapeGeom = { box, rotation: 0, outline: [{ x: 50, y: 0 }, { x: 100, y: 30 }, { x: 50, y: 60 }, { x: 0, y: 30 }], closed: true, bounds: box };
    close(contactPoint(diamond, EDGE_MIDPOINTS.bottom, 0), { x: 50, y: 60 });
    const tri: ShapeGeom = { box, rotation: 0, outline: [{ x: 50, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }], closed: true, bounds: box };
    const p = contactPoint(tri, EDGE_MIDPOINTS.left, 0);
    expect(distToPolyline(p, tri.outline, true)).toBeLessThan(1e-9);
    // Pushed out by the gap: away from the shape, off the outline.
    const out = contactPoint(tri, EDGE_MIDPOINTS.left, G);
    expect(pointInPolygon(out, tri.outline)).toBe(false);
    // Vertex contacts (triangle apex, diamond tips, box corners) push straight out of the corner.
    close(contactPoint(tri, EDGE_MIDPOINTS.top, G), { x: 50, y: -G });
    close(contactPoint(diamond, EDGE_MIDPOINTS.left, G), { x: -G, y: 30 });
    const corner = contactPoint(rect(0, 0, 100, 60), { x: 1, y: 1 }, G);
    close(corner, { x: 100 + G / Math.SQRT2, y: 60 + G / Math.SQRT2 });
    // Reversed winding gives the same result.
    const rev: ShapeGeom = { ...diamond, outline: [...diamond.outline].reverse() };
    close(contactPoint(rev, EDGE_MIDPOINTS.left, G), { x: -G, y: 30 });
  });

  it("pushes the gap outward on concave outlines", () => {
    const box = { x: 0, y: 0, w: 100, h: 100 };
    // A "U": the notch's floor is at y=50, opening upward between x=30..70.
    const u: ShapeGeom = { box, rotation: 0, closed: true, bounds: box, outline: [
      { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 50 }, { x: 70, y: 50 }, { x: 70, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 },
    ] };
    const p = contactPoint(u, { x: 0.5, y: 0.5 }, G);
    close(p, { x: 50, y: 50 - G });
    expect(pointInPolygon(p, u.outline)).toBe(false);
  });

  it("picks the nearest side midpoint", () => {
    const g = rect(0, 0, 100, 60);
    expect(midpointAnchorNear(g, { x: 500, y: 40 })).toEqual(EDGE_MIDPOINTS.right);
    expect(midpointAnchorNear(g, { x: 20, y: -100 })).toEqual(EDGE_MIDPOINTS.top);
  });

  it("slides along the outline and snaps back to a midpoint", () => {
    const g = rect(0, 0, 100, 60);
    const s = slideAnchor(g, { x: 80, y: -15 }, 10);
    expect(s).toEqual({ x: 0.8, y: 0 });
    expect(slideAnchor(g, { x: 55, y: -15 }, 10)).toEqual(EDGE_MIDPOINTS.top);
    expect(slideAnchor(g, { x: 105, y: 10 }, 10).x).toBe(1);
  });

  it("pageToAnchor inverts anchorPoint on a rotated box", () => {
    const g = rect(10, 20, 100, 60, 0.7);
    const anchor = { x: 0.25, y: 0.9 };
    const back = pageToAnchor(g, anchorPoint(g, anchor));
    expect(back.x).toBeCloseTo(0.25);
    expect(back.y).toBeCloseTo(0.9);
  });
});

describe("side-aware elbows", () => {
  const rect = (x: number, y: number, w: number, h: number, rotation = 0): ShapeGeom => {
    const box = { x, y, w, h };
    return { box, rotation, outline: boxCorners(box, rotation), closed: true, bounds: box };
  };
  const bind = (toId: string, terminal: "start" | "end", anchor: { x: number; y: number }, isPrecise = true): BindingRecord => ({
    id: `binding:${terminal}abcdef`, type: "arrow", fromId: "shape:arrow01", toId, terminal, normalizedAnchor: anchor, isPrecise,
  });
  const arrow = { x: 0, y: 0, props: { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } } } as ShapeOf<"arrow">;
  const shapes: Record<string, ShapeGeom> = { "shape:a": rect(0, 0, 100, 60), "shape:b": rect(400, -300, 100, 60) };
  const get = (id: string) => shapes[id] ?? null;

  it("bound ends carry their side's outward direction", () => {
    const ends = resolveArrowEnds(arrow, [bind("shape:a", "start", EDGE_MIDPOINTS.top), bind("shape:b", "end", EDGE_MIDPOINTS.bottom)], get);
    expect(ends.da).toEqual({ x: 0, y: -1 });
    expect(ends.db).toEqual({ x: 0, y: 1 });
    // Elbow goes up out of A first even though B is mostly to the side.
    const r = arrowRoute("elbow", ends.a, ends.b, 0, ends.da, ends.db);
    expect(r[1]!.x).toBeCloseTo(ends.a.x);
    expect(r[1]!.y).toBeLessThan(ends.a.y);
  });

  it("rotated shapes and legacy ends get a direction too; free ends none", () => {
    const rot = { "shape:a": rect(0, 0, 100, 60, Math.PI / 2), "shape:b": rect(400, 0, 100, 60) };
    const ends = resolveArrowEnds(arrow, [bind("shape:a", "start", EDGE_MIDPOINTS.right), bind("shape:b", "end", { x: 0.5, y: 0.5 }, false)], (id) => rot[id as keyof typeof rot] ?? null);
    expect(ends.da).toEqual({ x: 0, y: 1 });
    expect(ends.db).toEqual({ x: -1, y: 0 });
    expect(resolveArrowEnds(arrow, [], get).da).toBeUndefined();
  });

  it("arrowheads aim from the nearest distinct point", () => {
    const r = [{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 40 }, { x: 16, y: 40 }];
    expect(headFrom(r, "end")).toEqual({ x: 16, y: 0 });
    expect(headFrom(r, "start")).toEqual({ x: 16, y: 0 });
  });

  it("dragging the bend handle puts the bend segment under the pointer", () => {
    const a = { x: 0, y: 0 }, b = { x: -100, y: 200 };
    const da = { x: 1, y: 0 }, db = { x: -1, y: 0 };
    const p = { x: 10, y: 150 };
    const { bend } = bendFromDrag("elbow", a, b, p, da, db);
    const layout = elbowLayout(a, b, bend, da, db);
    expect(bendHandlePoint(layout.route, layout.seg).y).toBeCloseTo(150);
  });
});

describe("newArrowProps", () => {
  it("takes kind, color, dash, size and heads from styles; bend 0, empty text, start at origin", () => {
    const p = newArrowProps(
      { kind: "curved", color: "blue", dash: "dotted", size: "l", arrowheadStart: "dot", arrowheadEnd: "none" },
      { x: 120, y: -40 },
    );
    expect(p).toEqual({
      start: { x: 0, y: 0 }, end: { x: 120, y: -40 }, bend: 0, text: "",
      kind: "curved", color: "blue", dash: "dotted", size: "l", arrowheadStart: "dot", arrowheadEnd: "none",
    });
  });
});
