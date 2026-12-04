import { describe, expect, it } from "vitest";
import { clampZoom, fitBounds, MAX_ZOOM, MIN_ZOOM, nextZoomStep, pageToScreen, panBy, screenToPage, viewportBounds, wheelZoomFactor, zoomAt } from "./camera";

describe("camera", () => {
  const cam = { x: 100, y: -50, z: 2 };

  it("round-trips screen and page points", () => {
    const p = { x: 12.5, y: -300 };
    const s = pageToScreen(cam, p);
    expect(s).toEqual({ x: (12.5 + 100) * 2, y: (-300 - 50) * 2 });
    const back = screenToPage(cam, s);
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it("zooms around the cursor, keeping the point under it fixed", () => {
    const cursor = { x: 320, y: 240 };
    const before = screenToPage(cam, cursor);
    const next = zoomAt(cam, cursor, 3);
    expect(next.z).toBe(3);
    const after = screenToPage(next, cursor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps zoom to 10%-400%", () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(MIN_ZOOM).toBe(0.1);
    expect(MAX_ZOOM).toBe(4);
    expect(zoomAt(cam, { x: 0, y: 0 }, 50).z).toBe(4);
  });

  it("pans by screen pixels independent of zoom", () => {
    const next = panBy(cam, 20, 10);
    expect(next).toEqual({ x: 110, y: -45, z: 2 });
  });

  it("computes the visible page rect", () => {
    expect(viewportBounds(cam, 800, 600)).toEqual({ x: -100, y: 50, w: 400, h: 300 });
  });

  it("fits bounds into the viewport and centers them", () => {
    const b = { x: 1000, y: 1000, w: 400, h: 200 };
    const c = fitBounds(b, 800, 600, 0, 4);
    expect(c.z).toBeCloseTo(2);
    const center = pageToScreen(c, { x: 1200, y: 1100 });
    expect(center.x).toBeCloseTo(400);
    expect(center.y).toBeCloseTo(300);
    // never zooms past maxZ
    expect(fitBounds({ x: 0, y: 0, w: 10, h: 10 }, 800, 600).z).toBe(1);
  });

  it("limits each wheel step to about 10%", () => {
    expect(wheelZoomFactor(-1000)).toBeCloseTo(1.1);
    expect(wheelZoomFactor(1000)).toBeCloseTo(1 / 1.1);
    expect(wheelZoomFactor(-5)).toBeGreaterThan(1);
  });

  it("steps through zoom presets", () => {
    expect(nextZoomStep(1, 1)).toBe(2);
    expect(nextZoomStep(1, -1)).toBe(0.5);
    expect(nextZoomStep(0.8, 1)).toBe(1);
    expect(nextZoomStep(4, 1)).toBe(4);
  });
});
