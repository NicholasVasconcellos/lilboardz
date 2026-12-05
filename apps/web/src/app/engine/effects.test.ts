import { describe, expect, it } from "vitest";
import { backgroundCss, boxRing, densify, MAX_RING_POINTS, parseColor, seeded, shade, withAlpha } from "./effects";

describe("theme effects", () => {
  it("parses hex and rgba", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255, 1]);
    expect(parseColor("#00000080")![3]).toBeCloseTo(0.5, 2);
    expect(parseColor("rgba(10, 20, 30, 0.4)")).toEqual([10, 20, 30, 0.4]);
    expect(parseColor("hotpink")).toBeNull();
  });
  it("shades and fades", () => {
    expect(shade("#000000", 1)).toBe("rgba(255, 255, 255, 1)");
    expect(shade("#ffffff", -0.5)).toBe("rgba(128, 128, 128, 1)");
    expect(shade("hotpink", 0.3)).toBe("hotpink");
    expect(withAlpha("#ff0000", 0.5)).toBe("rgba(255, 0, 0, 0.5)");
  });
  it("seeded random is stable per id", () => {
    const a = seeded("shape:abc"), b = seeded("shape:abc");
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it("background css for every kind", () => {
    expect(backgroundCss({ kind: "solid", color: "#111" })).toBe("#111");
    expect(backgroundCss({ kind: "linear", angle: 90, stops: [[0, "#000"], [1, "#fff"]] })).toContain("linear-gradient(180deg");
    expect(backgroundCss({ kind: "blobs", color: "#eee", blobs: [{ x: 0.5, y: 0.5, r: 0.3, color: "#f00" }] })).toContain("radial-gradient");
  });
  it("caps wobbly outline points for huge shapes", () => {
    expect(boxRing({ x: 0, y: 0, w: 1e6, h: 1e6 }, 12).length).toBeLessThanOrEqual(MAX_RING_POINTS);
    expect(boxRing({ x: 0, y: 0, w: 200, h: 200 }, 12).length).toBe(2 * (3 + 3) + 4);
    const square = [{ x: 0, y: 0 }, { x: 1e6, y: 0 }, { x: 1e6, y: 1e6 }, { x: 0, y: 1e6 }];
    expect(densify(square, 24).length).toBeLessThanOrEqual(MAX_RING_POINTS + square.length);
    expect(densify([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }], 50).length).toBe(2 + 3 + 2);
  });
});
