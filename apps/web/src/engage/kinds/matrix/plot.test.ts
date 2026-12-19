import { describe, expect, it } from "vitest";
import { clampValue, fanOut, fromPx, readableOn, toPx } from "./plot";

const plot = { x: 10, y: 20, side: 200 };

describe("matrix plot geometry", () => {
  it("round trips at 0, 50, 100; y is inverted", () => {
    for (const v of [0, 50, 100]) {
      const p = toPx(plot, v, v);
      expect(fromPx(plot, p.x, p.y)).toEqual({ x: v, y: v });
    }
    expect(toPx(plot, 0, 0)).toEqual({ x: 10, y: 220 });
    expect(toPx(plot, 100, 100)).toEqual({ x: 210, y: 20 });
  });
  it("clamps outside the grid and rounds", () => {
    expect(fromPx(plot, -50, 500)).toEqual({ x: 0, y: 0 });
    expect(fromPx(plot, 900, -9)).toEqual({ x: 100, y: 100 });
    expect(clampValue(12.6)).toBe(13);
    expect(clampValue(NaN)).toBe(0);
  });
  it("fan-out is deterministic, separates markers and keeps them inside", () => {
    const pts = [{ x: 10, y: 20 }, { x: 10, y: 20 }, { x: 10, y: 20 }, { x: 100, y: 100 }];
    const a = fanOut(pts, plot);
    expect(fanOut(pts, plot)).toEqual(a);
    expect(new Set(a.slice(0, 3).map((p) => `${p.x},${p.y}`)).size).toBe(3);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(10);
      expect(p.y).toBeGreaterThanOrEqual(20);
    }
    expect(a[3]).toEqual({ x: 100, y: 100 });
  });
  it("readable text color", () => {
    expect(readableOn("#ffe27a")).toBe("#000000");
    expect(readableOn("#2f5fd0")).toBe("#ffffff");
  });
});
