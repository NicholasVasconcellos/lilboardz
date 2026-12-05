import { describe, expect, it } from "vitest";
import { polylineAt, polylineLength, polylinePrefix } from "./polyline";

const straight = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
const elbow = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 100 }];
const curve = Array.from({ length: 33 }, (_, i) => ({ x: i * 10, y: Math.sin(i / 5) * 40 }));

describe("polyline", () => {
  it("polylineAt at t = 0, 0.5, 1 on a straight, an elbow and a 33-point curve", () => {
    expect(polylineAt(straight, 0)).toEqual({ x: 0, y: 0 });
    expect(polylineAt(straight, 0.5)).toEqual({ x: 50, y: 0 });
    expect(polylineAt(straight, 1)).toEqual({ x: 100, y: 0 });
    expect(polylineLength(elbow)).toBe(200);
    expect(polylineAt(elbow, 0.5)).toEqual({ x: 50, y: 50 });
    expect(polylineAt(elbow, 1)).toEqual({ x: 100, y: 100 });
    const end = polylineAt(curve, 1);
    expect(end.x).toBeCloseTo(320);
    expect(end.y).toBeCloseTo(curve[32]!.y);
    const mid = polylineAt(curve, 0.5);
    expect(mid.x).toBeGreaterThan(100);
    expect(mid.x).toBeLessThan(220);
  });
  it("polylinePrefix ends exactly at polylineAt(t) and keeps earlier vertices", () => {
    const pre = polylinePrefix(elbow, 0.75);
    expect(pre.slice(0, 3)).toEqual(elbow.slice(0, 3));
    expect(pre[pre.length - 1]).toEqual(polylineAt(elbow, 0.75));
    expect(polylinePrefix(elbow, 0)).toEqual([{ x: 0, y: 0 }]);
  });
  it("clamps t outside 0..1; empty and zero-length routes do not throw", () => {
    expect(polylineAt(straight, -1)).toEqual({ x: 0, y: 0 });
    expect(polylineAt(straight, 5)).toEqual({ x: 100, y: 0 });
    expect(polylineAt([], 0.5)).toEqual({ x: 0, y: 0 });
    expect(polylinePrefix([], 0.5)).toEqual([]);
    const z = [{ x: 3, y: 4 }, { x: 3, y: 4 }];
    expect(polylineAt(z, 0.5)).toEqual({ x: 3, y: 4 });
    expect(polylineAt([{ x: 1, y: 2 }], 0.5)).toEqual({ x: 1, y: 2 });
  });
});
