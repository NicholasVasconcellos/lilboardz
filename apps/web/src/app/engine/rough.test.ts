import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { classic, getTheme, type ShapeOf } from "@open-board/schema";
import { clearRoughCache, decimate, opsToD, ROUGH_CACHE_MAX, ROUGH_MIN_ZOOM, roughActive, roughBuilds, roughD, roughSeed, roundedRectD } from "./rough";
import { arrowRough, dashAlpha, dashArray, drawShape, geoRough, rectRough } from "./render";
import { drawGrid } from "./effects";
import { shapeToSvg } from "./export";
import { ensureThemeFonts, themeFontSpecs } from "./fonts";
import { invalidateTextMetrics, measure } from "./text";
import type { ShapeGeom } from "./shapes";
import { setActiveTheme } from "./theme";

const paper = getTheme("paper");
afterAll(() => setActiveTheme(classic));

const geo = (id: string, x = 0, extra: Partial<ShapeOf<"geo">["props"]> = {}): ShapeOf<"geo"> => ({
  id, type: "geo", parentId: "page:main", index: "a1", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 100, geo: "rectangle", color: "black", fill: "solid", fillColor: "blue", dash: "solid", size: "m", align: "middle", text: "", strokeWidth: 3, ...extra } as ShapeOf<"geo">["props"],
});

describe("rough strokes (Paper theme)", () => {
  beforeEach(() => {
    setActiveTheme(paper);
    clearRoughCache();
  });

  it("seeds are stable per id and never 0", () => {
    expect(roughSeed("shape:abc")).toBe(roughSeed("shape:abc"));
    expect(roughSeed("shape:abc")).not.toBe(roughSeed("shape:abd"));
    expect(roughSeed("")).toBeGreaterThan(0);
  });

  it("same shape gives the same sketch, even after the cache is cleared; other ids differ", () => {
    const spec = rectRough("geo", "shape:a", 200, 100, 12);
    const d1 = roughD(spec.key, "shape:a", spec.src);
    clearRoughCache();
    const d2 = roughD(spec.key, "shape:a", spec.src);
    expect(d1).toBe(d2);
    expect(d1).toMatch(/^M/);
    const other = rectRough("geo", "shape:b", 200, 100, 12);
    expect(roughD(other.key, "shape:b", other.src)).not.toBe(d1);
  });

  it("moving a shape reuses its cached sketch; resizing regenerates", () => {
    const a = geoRough(geo("shape:a", 0))!;
    const moved = geoRough(geo("shape:a", 500))!;
    expect(moved.key).toBe(a.key);
    const n = roughBuilds();
    roughD(a.key, "shape:a", a.src);
    roughD(moved.key, "shape:a", moved.src);
    expect(roughBuilds()).toBe(n + 1);
    const resized = geoRough(geo("shape:a", 0, { w: 300 }))!;
    expect(resized.key).not.toBe(a.key);
  });

  it("arrow keys are relative to the first point (panning an arrow reuses it)", () => {
    const arrow = { id: "shape:ar", props: { kind: "curved" } } as unknown as ShapeOf<"arrow">;
    const route = Array.from({ length: 40 }, (_, i) => ({ x: i * 10, y: Math.sin(i / 6) * 50 }));
    const a = arrowRough(arrow, route);
    const b = arrowRough(arrow, route.map((p) => ({ x: p.x + 300, y: p.y + 70 })));
    expect(b.key).toBe(a.key);
    expect(decimate(route).length).toBe(12);
  });

  it("cache stays capped", () => {
    const src = () => ({ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], curve: false });
    for (let i = 0; i < ROUGH_CACHE_MAX + 50; i++) roughD(`t|${i}`, "shape:x", src);
    const before = roughBuilds();
    roughD(`t|${ROUGH_CACHE_MAX + 49}`, "shape:x", src); // most recent: still cached
    expect(roughBuilds()).toBe(before);
    roughD("t|0", "shape:x", src); // oldest: evicted
    expect(roughBuilds()).toBe(before + 1);
  });

  it("only rough themes draw rough, and far zoom falls back to plain lines unless exporting", () => {
    expect(roughActive(1)).toBe(true);
    expect(roughActive(ROUGH_MIN_ZOOM / 2)).toBe(false);
    expect(roughActive(0.1, true)).toBe(true);
    setActiveTheme(classic);
    expect(roughActive(1)).toBe(false);
  });

  it("path helpers emit plain SVG path data", () => {
    expect(opsToD([["M", 0, 0], ["L", 10.123, 5], ["Z"]])).toBe("M0 0L10.12 5Z");
    expect(roundedRectD(100, 50, 0)).toBe("M0 0L100 0L100 50L0 50Z");
    expect(roundedRectD(100, 50, 10)).toContain("C");
  });

  it("SVG export of a Paper shape has a hard shadow and the same rough outline every time", () => {
    const s = geo("shape:svg");
    const g = { rotation: 0, box: { x: 0, y: 0, w: 200, h: 100 } } as unknown as ShapeGeom;
    const a = shapeToSvg(s, g);
    expect(a).toBe(shapeToSvg(s, g));
    expect(a).toContain(`fill="${paper.geo.shadow!.color}"`);
    expect(a).toContain('fill="none" stroke="#161616"');
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${a}</svg>`, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  });

  it("solid fills use the theme's text color (white on red and blue)", async () => {
    const { textPaint } = await import("./render");
    expect(textPaint(geo("shape:t")).color).toBe("#ffffff");
    expect(textPaint(geo("shape:t", 0, { fillColor: "yellow" })).color).not.toBe("#ffffff");
    setActiveTheme(classic);
    // Classic has no solidText: back to best contrast.
    expect(textPaint(geo("shape:t", 0, { color: "yellow", fillColor: undefined })).color).not.toBe("#ffffff");
  });
});

describe("rough strokes on canvas", () => {
  beforeEach(() => {
    setActiveTheme(paper);
    clearRoughCache();
  });

  function mockCtx() {
    const calls: { op: string; args: unknown[] }[] = [];
    const state = { globalAlpha: 1 };
    const target: Record<string, unknown> = {
      canvas: { width: 800, height: 600 },
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      createLinearGradient: () => ({ addColorStop() {} }),
    };
    const ctx = new Proxy(target, {
      get(t, k: string) {
        if (k in t) return t[k];
        if (k === "globalAlpha") return state.globalAlpha;
        return (...args: unknown[]) => calls.push({ op: k, args: [...args, state.globalAlpha] });
      },
      set(_t, k: string, v) {
        if (k === "globalAlpha") state.globalAlpha = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, calls };
  }
  const draw = (s: ShapeOf<"geo">, zoom = 1) => {
    const m = mockCtx();
    const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
    drawShape(m.ctx, s, { zoom, geom: () => ({ box, rotation: s.rotation }) as unknown as ShapeGeom });
    return m.calls;
  };

  it("strokes the cached outline at the shape origin inside the rotation, at the shape's opacity", () => {
    const s = { ...geo("shape:rot", 40), y: 30, rotation: 0.7, opacity: 0.5 };
    const calls = draw(s);
    const rot = calls.findIndex((c) => c.op === "rotate");
    const tr = calls.findIndex((c, i) => i > rot && c.op === "translate" && c.args[0] === 40 && c.args[1] === 30);
    expect(rot).toBeGreaterThanOrEqual(0);
    expect(tr).toBeGreaterThan(rot);
    const stroke = calls.find((c, i) => i > tr && c.op === "stroke");
    expect(stroke!.args[0]).toBeInstanceOf(Path2D);
    expect(stroke!.args[1]).toBe(0.5);
    expect(roughBuilds()).toBeGreaterThan(0);
  });

  it("keeps plain strokes for borderless and layered shapes, and when zoomed far out", () => {
    const n = roughBuilds();
    draw(geo("shape:nb", 0, { strokeWidth: 0, fill: "none" }));
    draw(geo("shape:ly", 0, { geo: "multi-document", w: 180, h: 130 }));
    draw(geo("shape:far"), ROUGH_MIN_ZOOM / 2);
    expect(roughBuilds()).toBe(n);
  });
});

describe("dash styles", () => {
  it("dash-dot has a dash and a dot", () => {
    expect(dashArray("dashdot", 2)).toEqual([6, 4, 0.01, 4]);
    expect(dashArray("solid", 2)).toEqual([]);
  });
  it("Paper draws dashed lines faint; other themes don't", () => {
    setActiveTheme(paper);
    expect(dashAlpha("dashed")).toBeLessThan(1);
    expect(dashAlpha("dashdot")).toBe(1);
    setActiveTheme(classic);
    expect(dashAlpha("dashed")).toBe(1);
  });
});

describe("ruled grid", () => {
  const ctx = () => ({ fillStyle: "", beginPath: vi.fn(), rect: vi.fn(), fill: vi.fn(), fillRect: vi.fn() });
  it("draws full-width rules only, plus a screen-fixed margin", () => {
    const c = ctx();
    drawGrid(c as unknown as CanvasRenderingContext2D, { x: 0, y: 0, z: 1 }, 800, 600, paper.canvas.grid, 1);
    expect(c.rect).toHaveBeenCalled();
    for (const call of c.rect.mock.calls) {
      expect(call[0]).toBe(0);
      expect(call[2]).toBe(800);
    }
    expect(c.rect.mock.calls.length).toBe(Math.ceil(600 / 28));
    expect(c.fillRect).toHaveBeenCalledTimes(1);
    expect(c.fillRect.mock.calls[0]![0]).toBe(paper.canvas.grid.margin!.x);
    // The margin stays put while panning.
    const c2 = ctx();
    drawGrid(c2 as unknown as CanvasRenderingContext2D, { x: -333, y: 91, z: 1 }, 800, 600, paper.canvas.grid, 1);
    expect(c2.fillRect.mock.calls[0]![0]).toBe(paper.canvas.grid.margin!.x);
  });
  it("other grids draw no margin", () => {
    const c = ctx();
    drawGrid(c as unknown as CanvasRenderingContext2D, { x: 0, y: 0, z: 1 }, 800, 600, classic.canvas.grid, 1);
    expect(c.fillRect).not.toHaveBeenCalled();
  });
});

describe("theme webfonts", () => {
  it("lists the Paper font faces to load", () => {
    const specs = themeFontSpecs(paper);
    expect(specs.some((s) => s.includes("Patrick Hand"))).toBe(true);
    expect(specs.some((s) => s.startsWith("700") && s.includes("Caveat"))).toBe(true);
  });
  it("never rejects (no Font Loading API in tests)", async () => {
    await expect(ensureThemeFonts(paper, 10)).resolves.toBeUndefined();
  });
  it("invalidateTextMetrics forces a re-measure", () => {
    const w1 = measure("hello", 10);
    invalidateTextMetrics();
    expect(measure("hello", 10)).toBe(w1);
  });
});
