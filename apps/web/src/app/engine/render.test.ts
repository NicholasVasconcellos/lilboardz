import { afterEach, describe, expect, it } from "vitest";
import { classic, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import { drawShape, iconBackground } from "./render";
import { OUTLINE, PALETTE, setActiveTheme } from "./theme";
import type { ShapeGeom } from "./shapes";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';
const icon = (props: Partial<ShapeOf<"icon">["props"]> = {}): ShapeOf<"icon"> => ({
  id: "shape:icon", typeName: "shape", type: "icon", parentId: "page:main", index: "a1",
  x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 64, h: 64, svg: SVG, name: "box", color: "black", ...props },
}) as ShapeOf<"icon">;

describe("iconBackground", () => {
  it("has no fill or outline by default", () => {
    expect(iconBackground(icon())).toMatchObject({ fill: null, stroke: null });
  });
  it("maps fill and fillColor like geo shapes", () => {
    expect(iconBackground(icon({ fill: "solid", fillColor: "white" })).fill).toBe(PALETTE.white.solid);
    expect(iconBackground(icon({ fill: "semi", fillColor: "red" })).fill).toBe(PALETTE.red.semi);
    expect(iconBackground(icon({ fill: "solid" })).fill).toBe(PALETTE.white.solid);
  });
  it("outlines with the stroke color, OUTLINE for white", () => {
    expect(iconBackground(icon({ strokeColor: "blue" })).stroke).toBe(PALETTE.blue.solid);
    expect(iconBackground(icon({ strokeColor: "white" })).stroke).toBe(OUTLINE);
  });
});

/** Minimal 2D context that records globalAlpha at each fill(). */
function stubCtx() {
  const fills: number[] = [];
  const stack: Array<Record<string, unknown>> = [];
  const state: Record<string, unknown> = { globalAlpha: 1 };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    fill: () => fills.push(state.globalAlpha as number),
    getTransform: () => ({ a: 1, b: 0 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills };
}

describe("glass theme fills", () => {
  afterEach(() => setActiveTheme(classic));
  const geo = (fill: "solid" | "semi") => ({
    id: "shape:geo", typeName: "shape", type: "geo", parentId: "page:main", index: "a1",
    x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 100, h: 80, geo: "rectangle", color: "black", fill, dash: "solid", size: "m", align: "middle", text: "", fillColor: "blue" },
  }) as ShapeRecord;
  const env = { zoom: 1, geom: (s: ShapeRecord): ShapeGeom => ({ box: { x: s.x, y: s.y, w: 100, h: 80 }, bounds: { x: s.x, y: s.y, w: 100, h: 80 }, rotation: 0, outline: [], closed: true }) };

  it("draws a solid fill opaque and a light fill with the theme alpha", () => {
    setActiveTheme({ ...classic, id: "glass-test", geo: { ...classic.geo, shadow: null, glass: { alpha: 0.5, highlight: "rgba(255, 255, 255, 0.7)" } } } as typeof classic);
    const solid = stubCtx();
    drawShape(solid.ctx, geo("solid"), env);
    expect(solid.fills[0]).toBe(1);
    const semi = stubCtx();
    drawShape(semi.ctx, geo("semi"), env);
    expect(semi.fills[0]).toBe(0.5);
  });
});

describe("embed card", () => {
  const embed = (w: number, h: number): ShapeRecord => ({
    id: "shape:embed1", type: "embed", parentId: "page:main", index: "a1",
    x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w, h, title: "YouTube video", source: { provider: "youtube", id: "dQw4w9WgXcQ" } },
  }) as ShapeRecord;
  const env = (zoom: number) => ({ zoom, geom: (s: ShapeRecord): ShapeGeom => ({ box: { x: 0, y: 0, w: 1, h: 1 }, bounds: { x: s.x, y: s.y, w: 1, h: 1 }, rotation: 0, outline: [], closed: true }) });

  it("drawShape draws an embed card without loading anything", () => {
    const texts: string[] = [];
    const { ctx, fills } = stubCtx();
    (ctx as unknown as { fillText: (t: string) => void }).fillText = (t: string) => texts.push(t);
    drawShape(ctx, embed(640, 360), env(1));
    expect(fills.length).toBeGreaterThan(0);
    expect(texts).toEqual(["youtube.com", "YouTube video"]);
    expect(document.querySelector("iframe")).toBeNull();
    // Tiny on screen: no text, no throw.
    const tiny = stubCtx();
    (tiny.ctx as unknown as { fillText: (t: string) => void }).fillText = (t: string) => texts.push(t);
    texts.length = 0;
    expect(() => drawShape(tiny.ctx, embed(1, 1), env(0.05))).not.toThrow();
    expect(texts).toEqual([]);
    expect(document.querySelector("iframe")).toBeNull();
  });
});
