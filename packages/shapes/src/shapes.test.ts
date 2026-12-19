import { describe, it, expect } from "vitest";
import {
  BASIC, BPMN, FLOWCHART, flatten, getShapeDef, hitOutline, listCategories, parseSvgPath, registerPack,
  searchShapes, shapeParts, toSvgPath, unregisterPack, opsBounds, hasShape, onShapesChanged,
} from "./index";

const all = [...new Set([...BASIC, ...FLOWCHART, ...BPMN])];

describe("built-in shapes", () => {
  it("has the three categories in order", () => {
    expect(listCategories().map((c) => c.id)).toEqual(["basic", "flowchart", "bpmn"]);
    expect(BASIC).toHaveLength(23);
  });

  it.each(all)("%s: geometry stays inside its box and is finite", (id) => {
    for (const [w, h] of [[160, 110], [40, 300], [300, 40]] as const) {
      const p = shapeParts(id, w, h);
      expect(p.body.length).toBeGreaterThan(0);
      for (const ops of [p.body, p.lines, p.ink]) {
        const b = opsBounds(ops);
        for (const v of [b.x, b.y, b.w, b.h]) expect(Number.isFinite(v)).toBe(true);
        if (!ops.length) continue;
        expect(b.x).toBeGreaterThanOrEqual(-0.5);
        expect(b.y).toBeGreaterThanOrEqual(-0.5);
        expect(b.x + b.w).toBeLessThanOrEqual(w + 0.5);
        expect(b.y + b.h).toBeLessThanOrEqual(h + 0.5);
      }
      expect(hitOutline(id, w, h).length).toBeGreaterThanOrEqual(3);
      expect(toSvgPath(p.body)).toMatch(/^M/);
    }
  });

  it("unknown ids fall back to a rectangle", () => {
    expect(getShapeDef("somepack/missing").id).toBe("rectangle");
    expect(hasShape("somepack/missing")).toBe(false);
  });

  it("search matches labels and keywords", () => {
    expect(searchShapes("decision").map((d) => d.id)).toContain("diamond");
    expect(searchShapes("database").map((d) => d.id)).toEqual(expect.arrayContaining(["cylinder", "bpmn-data-store"]));
    expect(searchShapes("zzzz")).toEqual([]);
  });
});

describe("svg path parser", () => {
  it("handles relative commands, shorthand and arcs", () => {
    const ops = parseSvgPath("M10 10 h80 v80 H10 z m5 5 l10 0 c 1 1 2 2 3 3 s 1 1 2 2 q 1 1 2 2 t 2 2 A 5 5 0 0 1 40 40");
    expect(ops[0]).toEqual(["M", 10, 10]);
    expect(ops).toContainEqual(["L", 90, 10]);
    expect(ops.filter((s) => s[0] === "Z")).toHaveLength(1);
    const last = ops[ops.length - 1]!;
    expect(last[0]).toBe("C");
    expect(last.slice(-2)).toEqual([40, 40]);
  });

  it("full circle from two arcs", () => {
    const sub = flatten(parseSvgPath("M0 50 A50 50 0 1 1 100 50 A50 50 0 1 1 0 50Z"))[0]!;
    for (const p of sub.pts) expect(Math.hypot(p.x - 50, p.y - 50)).toBeCloseTo(50, 0);
  });

  it("rejects junk", () => {
    expect(() => parseSvgPath("M0 0 L<script>")).toThrow();
    expect(() => parseSvgPath("10 10")).toThrow();
    expect(() => parseSvgPath("M0 0 X1 1")).toThrow();
    expect(() => parseSvgPath("M" + "1 ".repeat(20_000))).toThrow();
  });

  it("accepts exponent numbers", () => {
    expect(parseSvgPath("M1e2 1E-5L2e1,0")).toEqual([["M", 100, 1e-5], ["L", 20, 0]]);
  });

  it("parses compact arc flags", () => {
    const a = parseSvgPath("M0 0a10 10 0 1100 10");
    const b = parseSvgPath("M0 0a10 10 0 1 1 0 10");
    expect(a).toEqual(b);
    expect(a[a.length - 1]!.slice(-2)).toEqual([0, 10]);
    expect(parseSvgPath("M0 0a5 5 0 0 1 10 0")).toEqual(parseSvgPath("M0 0a5 5 0 0110 0"));
    expect(() => parseSvgPath("M0 0a5 5 0 2 1 10 0")).toThrow();
  });

  it("rejects coordinates that overflow", () => {
    expect(() => parseSvgPath("M1e308 0" + " l1e308 0".repeat(3))).toThrow(/range/);
    expect(() => parseSvgPath("M1e308 0 h1e308")).toThrow(/range/);
  });

  it("smooth curve with no previous curve uses the current point", () => {
    expect(parseSvgPath("M5 5 S10 10 20 20")[1]).toEqual(["C", 5, 5, 10, 10, 20, 20]);
  });
});

describe("shape packs", () => {
  const pack = {
    id: "demo",
    label: "Demo pack",
    license: "CC0-1.0",
    shapes: [
      { id: "badge", label: "Badge", viewBox: [100, 100], path: "M50 0 L100 50 L50 100 L0 50 Z", lines: "M25 50 H75", keywords: ["award"] },
      { id: "pill", label: "Pill", viewBox: [200, 100], path: "M50 0 H150 A50 50 0 0 1 150 100 H50 A50 50 0 0 1 50 0 Z", text: [20, 10, 160, 80], size: [120, 60] },
    ],
  };

  it("registers a category, scales to the box and is searchable", () => {
    let changes = 0;
    const off = onShapesChanged(() => changes++);
    const info = registerPack(pack);
    expect(info.shapes).toEqual(["demo/badge", "demo/pill"]);
    expect(listCategories().map((c) => c.id)).toContain("demo");
    const b = opsBounds(shapeParts("demo/badge", 50, 20).body);
    expect(b.w).toBeCloseTo(50);
    expect(b.h).toBeCloseTo(20);
    expect(shapeParts("demo/pill", 100, 50).text).toEqual({ x: 10, y: 5, w: 80, h: 40 });
    expect(getShapeDef("demo/pill").size).toEqual([120, 60]);
    expect(searchShapes("award").map((d) => d.id)).toEqual(["demo/badge"]);
    expect(changes).toBeGreaterThan(0);
    off();
    unregisterPack("demo");
    expect(hasShape("demo/badge")).toBe(false);
  });

  it("rejects bad packs with readable errors", () => {
    expect(() => registerPack({ ...pack, id: "Bad Id" })).toThrow(/Invalid shape pack/);
    expect(() => registerPack({ ...pack, id: "basic" })).toThrow(/reserved/);
    expect(() => registerPack({ ...pack, shapes: [{ ...pack.shapes[0], path: "M0 0 L<x>" }] })).toThrow(/badge/);
    expect(() => registerPack({ ...pack, shapes: [pack.shapes[0], pack.shapes[0]] })).toThrow(/Duplicate/);
    expect(() => registerPack({ ...pack, shapes: [{ ...pack.shapes[0], svg: "<svg/>" }] })).toThrow();
  });
});
