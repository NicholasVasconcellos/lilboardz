import { describe, expect, it } from "vitest";
import { BoardStore } from "../store";
import { buildSeed } from "./kit";
import { getLesson } from "./lessons";
import { resolveAnchor } from "./anchors";
import { flush, useEditors } from "./testkit";

const mk = useEditors();

function rect(el: Element, r: { x: number; y: number; w: number; h: number }) {
  el.getBoundingClientRect = () => ({ left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, x: r.x, y: r.y, toJSON() {} }) as DOMRect;
}

async function setup() {
  const lesson = getLesson("select-move-resize")!;
  const seed = buildSeed(lesson.def);
  const store = new BoardStore("tutorial", { persist: false });
  store.put(seed.records);
  const ed = mk(store);
  await store.whenLoaded;
  await flush();
  rect(ed.container, { x: 0, y: 0, w: 1000, h: 700 });
  const ctx = { ref: (n: string) => seed.refs.get(n) };
  return { ed, ctx };
}

describe("resolveAnchor", () => {
  it("resolves a tool anchor from data-tb-id and a ui anchor from data-tour", async () => {
    const { ed, ctx } = await setup();
    const root = document.createElement("div");
    root.innerHTML = '<div class="ob-toolbar"><div data-tb-id="sticky"></div></div><div data-tour="zoombar"></div>';
    rect(root.querySelector('[data-tb-id="sticky"]')!, { x: 400, y: 640, w: 40, h: 40 });
    rect(root.querySelector('[data-tour="zoombar"]')!, { x: 800, y: 10, w: 180, h: 40 });
    expect(resolveAnchor({ kind: "tool", id: "sticky" }, ed, ctx, root)).toEqual({ x: 400, y: 640, w: 40, h: 40 });
    expect(resolveAnchor({ kind: "ui", id: "zoombar" }, ed, ctx, root)).toEqual({ x: 800, y: 10, w: 180, h: 40 });
  });

  it("returns null for a missing element and for kind none", async () => {
    const { ed, ctx } = await setup();
    const root = document.createElement("div");
    expect(resolveAnchor({ kind: "tool", id: "frame" }, ed, ctx, root)).toBeNull();
    expect(resolveAnchor({ kind: "ui", id: "undo" }, ed, ctx, root)).toBeNull();
    expect(resolveAnchor({ kind: "none" }, ed, ctx, root)).toBeNull();
    expect(resolveAnchor({ kind: "shape", ref: "nope" }, ed, ctx, root)).toBeNull();
  });

  it("shape, selection and handle anchors follow the camera", async () => {
    const { ed, ctx } = await setup();
    ed.setCamera({ x: 100, y: 100, z: 1 });
    const a = resolveAnchor({ kind: "shape", ref: "a" }, ed, ctx)!;
    ed.setCamera({ x: 150, y: 100, z: 1 });
    const b = resolveAnchor({ kind: "shape", ref: "a" }, ed, ctx)!;
    expect(b.x - a.x).toBeCloseTo(50);
    ed.setCamera({ x: 150, y: 100, z: 2 });
    const c = resolveAnchor({ kind: "shape", ref: "a" }, ed, ctx)!;
    expect(c.w).toBeCloseTo(a.w * 2);
    ed.setTool("select");
    ed.setSelection([ctx.ref("a")!]);
    const sel = resolveAnchor({ kind: "selection" }, ed, ctx)!;
    expect(sel).toEqual(c);
    const h = resolveAnchor({ kind: "handle", id: "se" }, ed, ctx)!;
    expect(Math.abs(h.x + h.w / 2 - (c.x + c.w))).toBeLessThan(12);
    expect(Math.abs(h.y + h.h / 2 - (c.y + c.h))).toBeLessThan(12);
    const dot = resolveAnchor({ kind: "quickDot", ref: "a", dir: "right" }, ed, ctx)!;
    expect(dot.x).toBeGreaterThan(c.x + c.w);
  });

  it("returns null for an off-screen shape", async () => {
    const { ed, ctx } = await setup();
    Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 700, configurable: true });
    ed.setCamera({ x: -50000, y: -50000, z: 1 });
    expect(resolveAnchor({ kind: "shape", ref: "a" }, ed, ctx)).toBeNull();
  });
});
