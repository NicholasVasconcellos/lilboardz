import { beforeAll, describe, expect, it, vi } from "vitest";
import { COLORS, getTheme } from "@open-board/schema";

const glass = getTheme("glass");
import {
  backgroundCss, beginGlassFrame, boxRing, densify, fillSurface, GLASS_BLUR_MIN_ZOOM, glassOver, luminance, MAX_RING_POINTS, parseColor, seeded,
  shade, withAlpha,
} from "./effects";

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

const ratio = (a: string, b: string) => {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

describe("glass", () => {
  it("glassOver blends the tint over the backdrop", () => {
    expect(glassOver("#ffffff", 0.5, "#000000")).toBe("rgba(128, 128, 128, 1)");
    expect(glassOver("#ff0000", 1, "#0000ff")).toBe("rgba(255, 0, 0, 1)");
    expect(glassOver("#ff0000", 0, "#0000ff")).toBe("rgba(0, 0, 255, 1)");
    // The fill's own alpha multiplies in.
    expect(glassOver("rgba(255, 255, 255, 0.5)", 0.5, "#000000")).toBe("rgba(64, 64, 64, 1)");
  });

  it("sticky text stays readable (WCAG AA) on every glass note, over light and dark backdrops", () => {
    const alpha = glass.sticky.glass!.alpha;
    for (const c of COLORS) {
      const sw = glass.palette[c];
      for (const bg of ["#eef1f8", glass.palette.blue.solid]) {
        expect(ratio(sw.noteText, glassOver(sw.note, alpha, bg)), `${c} over ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

/** Records the 2D calls fillSurface makes. */
function mockCtx(scale = 1) {
  const calls: { op: string; args: unknown[] }[] = [];
  const state = { globalAlpha: 1 };
  const grad = { addColorStop() {} };
  const target: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    getTransform: () => ({ a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 }),
    createLinearGradient: () => grad,
  };
  const ctx = new Proxy(target, {
    get(t, k: string) {
      if (k in t) return t[k];
      if (k === "globalAlpha") return state.globalAlpha;
      return (...args: unknown[]) => {
        calls.push({ op: k, args });
      };
    },
    set(t, k: string, v) {
      if (k === "globalAlpha") state.globalAlpha = v;
      calls.push({ op: `set:${k}`, args: [v] });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, frosted: () => calls.filter((c) => c.op === "drawImage").length };
}

describe("glass surfaces", () => {
  beforeAll(() => {
    // jsdom has no 2D canvas: give the scratch canvas a do-nothing context.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => new Proxy({}, { get: () => () => {}, set: () => true }) as never,
    );
  });
  const box = { x: 0, y: 0, w: 200, h: 200 };
  const tok = glass.sticky;

  it("frosts the backdrop at normal zoom", () => {
    beginGlassFrame(60);
    const m = mockCtx();
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, 1);
    expect(m.frosted()).toBe(1);
  });

  it("skips the blur when zoomed out, over budget, tiny on screen, or frost is off", () => {
    beginGlassFrame(60);
    let m = mockCtx(GLASS_BLUR_MIN_ZOOM * 0.8);
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, GLASS_BLUR_MIN_ZOOM * 0.8);
    expect(m.frosted()).toBe(0);
    m = mockCtx();
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, 1, { frost: false });
    expect(m.frosted()).toBe(0);
    m = mockCtx();
    fillSurface(m.ctx, new Path2D(), { x: 0, y: 0, w: 10, h: 10 }, "#c4ecfa", tok, 1);
    expect(m.frosted()).toBe(0);
    beginGlassFrame(1);
    m = mockCtx();
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, 1);
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, 1);
    expect(m.frosted()).toBe(1);
  });

  it("casts the shadow outside the glass only, then tints at the glass alpha", () => {
    beginGlassFrame(0);
    const m = mockCtx();
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, 1);
    const clipEvenOdd = m.calls.findIndex((c) => c.op === "clip" && c.args[1] === "evenodd");
    const shadow = m.calls.findIndex((c) => c.op === "set:shadowColor");
    expect(clipEvenOdd).toBeGreaterThanOrEqual(0);
    expect(shadow).toBeGreaterThan(clipEvenOdd);
    const tint = m.calls.find((c) => c.op === "set:fillStyle" && c.args[0] === "#c4ecfa");
    expect(tint).toBeTruthy();
    const alphas = m.calls.filter((c) => c.op === "set:globalAlpha").map((c) => c.args[0]);
    expect(alphas).toContain(tok.glass!.alpha);
  });

  it("is tint only below the effect zoom (no shadow, sheen or rim)", () => {
    beginGlassFrame(60);
    const m = mockCtx(0.2);
    fillSurface(m.ctx, new Path2D(), box, "#c4ecfa", tok, 0.2);
    expect(m.calls.some((c) => c.op === "set:shadowColor" || c.op === "stroke" || c.op === "drawImage")).toBe(false);
    expect(m.calls.filter((c) => c.op === "fill")).toHaveLength(1);
  });
});
