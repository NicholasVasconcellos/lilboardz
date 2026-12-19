import { describe, expect, it } from "vitest";
import { IDENTITY, MAX_SCALE, clampView, panBy, toPicture, toScreen, zoomAt } from "./panzoom";

describe("panzoom", () => {
  it("zoom keeps the point fixed and clamps the scale", () => {
    const v = zoomAt(IDENTITY, 2, 0.3, 0.6, 1, 1);
    expect(v.s).toBe(2);
    const p = toPicture(IDENTITY, 0.3, 0.6, 1, 1);
    const s = toScreen(v, p.x, p.y, 1, 1);
    expect(s.x).toBeCloseTo(0.3);
    expect(s.y).toBeCloseTo(0.6);
    expect(zoomAt(IDENTITY, 100, 0.5, 0.5, 1, 1).s).toBe(MAX_SCALE);
    expect(zoomAt(IDENTITY, 0.1, 0.5, 0.5, 1, 1)).toEqual(IDENTITY);
  });
  it("pan clamps to the picture; scale 1 has no offset", () => {
    expect(panBy(IDENTITY, 0.2, 0.2, 1, 1)).toEqual(IDENTITY);
    const v = zoomAt(IDENTITY, 2, 0, 0, 1, 1);
    expect(panBy(v, -5, -5, 1, 1)).toEqual({ s: 2, tx: -1, ty: -1 });
    expect(clampView({ s: 1, tx: -0.3, ty: 0.2 }, 1, 1)).toEqual(IDENTITY);
  });
  it("screen to picture round trips; points outside clamp to the edge", () => {
    for (const f of [1, 1.5, 3, 5]) {
      const v = zoomAt(IDENTITY, f, 0.7, 0.2, 400, 300);
      const q = toPicture(v, 123, 77, 400, 300);
      const s = toScreen(v, q.x, q.y, 400, 300);
      expect(s.x).toBeCloseTo(123);
      expect(s.y).toBeCloseTo(77);
    }
    expect(toPicture(IDENTITY, -10, 500, 400, 300)).toEqual({ x: 0, y: 1 });
  });
});
