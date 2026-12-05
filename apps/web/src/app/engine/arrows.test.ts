import { describe, expect, it } from "vitest";
import { arrowRoute, bendFromDrag, polylineMid } from "./arrows";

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
