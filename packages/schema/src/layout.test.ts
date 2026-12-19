import { describe, expect, it } from "vitest";
import {
  alignMoves, collectUnits, distributeMoves, flowSides, layoutMoves, rotatedAabb, tidyMoves,
  type LayoutBox, type LayoutEdge, type LayoutItem, type LayoutMove, type LayoutUnit,
} from "./layout";

const u = (id: string, x: number, y: number, w = 100, h = 100): LayoutUnit => ({ id, box: { x, y, w, h } });
const item = (id: string, x: number, y: number, o: Partial<LayoutItem> = {}): LayoutItem => ({
  id, box: { x, y, w: 100, h: 100 }, parentId: "page:page", locked: false, groupId: null, boundArrow: false, ...o,
});
/** Boxes after applying moves. */
const apply = (units: LayoutUnit[], moves: LayoutMove[]): Record<string, LayoutBox> => {
  const out: Record<string, LayoutBox> = {};
  units.forEach((un) => { out[un.id] = { ...un.box }; });
  for (const m of moves) { out[m.id]!.x += m.dx; out[m.id]!.y += m.dy; }
  return out;
};
const overlapping = (boxes: LayoutBox[]) => {
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    if (a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6) return true;
  }
  return false;
};

describe("rotatedAabb", () => {
  it("returns the box for rotation 0", () => {
    const b = { x: 1, y: 2, w: 3, h: 4 };
    expect(rotatedAabb(b, 0)).toBe(b);
  });
  it("a 100x50 box at 90° becomes 50x100 around the same center", () => {
    const r = rotatedAabb({ x: 0, y: 0, w: 100, h: 50 }, Math.PI / 2);
    expect(r.w).toBeCloseTo(50); expect(r.h).toBeCloseTo(100);
    expect(r.x).toBeCloseTo(25); expect(r.y).toBeCloseTo(-25);
  });
  it("45° grows both sides", () => {
    const r = rotatedAabb({ x: 0, y: 0, w: 100, h: 100 }, Math.PI / 4);
    expect(r.w).toBeCloseTo(141.42, 1); expect(r.h).toBeCloseTo(141.42, 1);
  });
});

describe("collectUnits", () => {
  it("skips locked shapes and reports them", () => {
    const s = collectUnits([item("a", 0, 0), item("b", 0, 0, { locked: true }), item("c", 0, 0)]);
    expect(s.units.map((x) => x.id)).toEqual(["a", "c"]);
    expect(s.skipped).toEqual(["b"]);
  });
  it("skips bound arrows and reports them, keeps free arrows", () => {
    const s = collectUnits([item("a", 0, 0), item("arr", 0, 0, { boundArrow: true }), item("free", 0, 0)]);
    expect(s.units.map((x) => x.id)).toEqual(["a", "free"]);
    expect(s.skipped).toEqual(["arr"]);
  });
  it("drops children of a selected frame without reporting them", () => {
    const s = collectUnits([item("f", 0, 0), item("kid", 0, 0, { parentId: "f" }), item("b", 0, 0)]);
    expect(s.units.map((x) => x.id)).toEqual(["f", "b"]);
    expect(s.skipped).toEqual([]);
  });
  it("a selected grandchild travels with its selected grandparent (frame between not selected)", () => {
    const s = collectUnits([
      item("outer", 0, 0), item("gk", 0, 0, { parentId: "inner", ancestorIds: ["inner", "outer"] }), item("b", 0, 0),
    ]);
    expect(s.units.map((x) => x.id)).toEqual(["outer", "b"]);
  });
  it("a child of a selected locked frame is its own unit", () => {
    const s = collectUnits([item("f", 0, 0, { locked: true }), item("kid", 0, 0, { parentId: "f" }), item("b", 0, 0)]);
    expect(s.units.map((x) => x.id)).toEqual(["kid", "b"]);
    expect(s.skipped).toEqual(["f"]);
  });
  it("a frame inside a locked selected frame carries its own children", () => {
    const s = collectUnits([
      item("lf", 0, 0, { locked: true }), item("f", 0, 0, { parentId: "lf" }),
      item("kid", 0, 0, { parentId: "f", ancestorIds: ["f", "lf"] }), item("b", 0, 0),
    ]);
    expect(s.units.map((x) => x.id)).toEqual(["f", "b"]);
  });
  it("a group among other shapes is one unit with the union box and all members", () => {
    const s = collectUnits([item("a", 0, 0, { groupId: "g" }), item("b", 200, 50, { groupId: "g" }), item("c", 500, 0)]);
    expect(s.units).toEqual([{ id: "a", box: { x: 0, y: 0, w: 300, h: 150 } }, { id: "c", box: { x: 500, y: 0, w: 100, h: 100 } }]);
    expect(s.members.get("a")).toEqual(["a", "b"]);
  });
  it("a selection that is one group yields its members as units", () => {
    const s = collectUnits([item("a", 0, 0, { groupId: "g" }), item("b", 200, 0, { groupId: "g" })]);
    expect(s.units.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("two groups are two units", () => {
    const s = collectUnits([
      item("a", 0, 0, { groupId: "g" }), item("b", 0, 0, { groupId: "h" }),
      item("c", 0, 0, { groupId: "g" }), item("d", 0, 0, { groupId: "h" }),
    ]);
    expect(s.units.map((x) => x.id)).toEqual(["a", "b"]);
    expect(s.members.get("b")).toEqual(["b", "d"]);
  });
});

describe("alignMoves", () => {
  const units = [u("a", 0, 0, 100, 100), u("b", 200, 50, 50, 50)];
  it("left/center/right/top/middle/bottom golden deltas", () => {
    expect(alignMoves(units, "left")).toEqual([{ id: "a", dx: 0, dy: 0 }, { id: "b", dx: -200, dy: 0 }]);
    expect(alignMoves(units, "center")).toEqual([{ id: "a", dx: 75, dy: 0 }, { id: "b", dx: -100, dy: 0 }]);
    expect(alignMoves(units, "right")).toEqual([{ id: "a", dx: 150, dy: 0 }, { id: "b", dx: 0, dy: 0 }]);
    expect(alignMoves(units, "top")).toEqual([{ id: "a", dx: 0, dy: 0 }, { id: "b", dx: 0, dy: -50 }]);
    expect(alignMoves(units, "middle")).toEqual([{ id: "a", dx: 0, dy: 0 }, { id: "b", dx: 0, dy: -25 }]);
    expect(alignMoves(units, "bottom")).toEqual([{ id: "a", dx: 0, dy: 0 }, { id: "b", dx: 0, dy: 0 }]);
  });
  it("fewer than 2 units gives no moves", () => {
    expect(alignMoves([u("a", 0, 0)], "left")).toEqual([]);
  });
  it("returns one move per unit in input order", () => {
    expect(alignMoves([u("z", 9, 0), u("a", 0, 0), u("m", 5, 0)], "left").map((m) => m.id)).toEqual(["z", "a", "m"]);
  });
});

describe("distributeMoves", () => {
  it("equal gaps, outermost stay (0, 150, 500 -> 0, 250, 500)", () => {
    const units = [u("a", 0, 0), u("c", 500, 0), u("b", 150, 0)];
    const after = apply(units, distributeMoves(units, "x"));
    expect([after.a!.x, after.b!.x, after.c!.x]).toEqual([0, 250, 500]);
  });
  it("fewer than 3 gives no moves", () => {
    expect(distributeMoves([u("a", 0, 0), u("b", 9, 0)], "x")).toEqual([]);
  });
  it("y axis", () => {
    const units = [u("a", 0, 0), u("b", 0, 120), u("c", 0, 400)];
    const after = apply(units, distributeMoves(units, "y"));
    expect(after.b!.y).toBe(200);
  });
});

describe("tidyMoves", () => {
  const messy = () => [
    u("a", 3, 0), u("b", 160, 12, 80, 100), u("c", 300, -5),
    u("d", 0, 150), u("e", 148, 162), u("f", 310, 140, 120, 90),
    u("g", 8, 290), u("h", 150, 300), u("i", 302, 280),
  ];
  it("messy 3x3 becomes an exact grid with aligned columns", () => {
    const units = messy();
    const after = apply(units, tidyMoves(units));
    expect(new Set([after.a!.x, after.d!.x, after.g!.x]).size).toBe(1);
    expect(new Set([after.b!.x, after.e!.x, after.h!.x]).size).toBe(1);
    expect(new Set([after.a!.y, after.b!.y, after.c!.y]).size).toBe(1);
    expect(overlapping(Object.values(after))).toBe(false);
  });
  it("keeps reading order", () => {
    const units = messy();
    const after = apply(units, tidyMoves(units));
    expect(after.a!.x).toBeLessThan(after.b!.x);
    expect(after.b!.x).toBeLessThan(after.c!.x);
    expect(after.a!.y).toBeLessThan(after.d!.y);
  });
  it("keeps the union top-left", () => {
    const units = messy();
    const after = apply(units, tidyMoves(units));
    const xs = Object.values(after).map((b) => b.x), ys = Object.values(after).map((b) => b.y);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.min(...ys)).toBe(-5);
  });
  it("gap is the median existing gap", () => {
    const units = [u("a", 0, 0), u("b", 150, 0), u("c", 320, 0), u("d", 480, 0)]; // gaps 50, 70, 60
    const after = apply(units, tidyMoves(units));
    expect([after.b!.x, after.c!.x, after.d!.x]).toEqual([160, 320, 480]);
  });
  it("gap clamps to 16 and 120", () => {
    const tight = [u("a", 0, 0), u("b", 102, 0), u("c", 204, 0)];
    expect(apply(tight, tidyMoves(tight)).b!.x).toBe(116);
    const wide = [u("a", 0, 0), u("b", 600, 0), u("c", 1200, 0)];
    expect(apply(wide, tidyMoves(wide)).b!.x).toBe(220);
  });
  it("falls back to 40 when everything overlaps", () => {
    const units = [u("a", 0, 0), u("b", 50, 0)];
    expect(apply(units, tidyMoves(units)).b!.x).toBe(140);
  });
  it("ragged rows (5,1,1) fall back to a sqrt grid", () => {
    const units = [
      ...[0, 1, 2, 3, 4].map((k) => u(`r${k}`, k * 150, 0)),
      u("s", 0, 200), u("t", 0, 400),
    ];
    const after = apply(units, tidyMoves(units));
    const rowsY = new Set(Object.values(after).map((b) => b.y));
    expect(rowsY.size).toBe(3); // ceil(sqrt(7)) = 3 columns -> 3 rows
    expect(after.r3!.y).toBeGreaterThan(after.r0!.y);
  });
  it("a pile of 9 overlapping items becomes 3x3", () => {
    const units = Array.from({ length: 9 }, (_, k) => u(`p${k}`, k * 3, k * 2));
    const after = apply(units, tidyMoves(units));
    expect(new Set(Object.values(after).map((b) => b.x)).size).toBe(3);
    expect(new Set(Object.values(after).map((b) => b.y)).size).toBe(3);
    expect(overlapping(Object.values(after))).toBe(false);
  });
  it("a short item top-aligned with tall ones stays in their row", () => {
    const units = [u("a", 0, 0, 200, 200), u("b", 260, 0, 100, 40), u("c", 400, 0, 200, 200)];
    const after = apply(units, tidyMoves(units));
    expect(new Set(Object.values(after).map((b) => b.y)).size).toBe(1);
    expect(after.a!.x).toBeLessThan(after.b!.x);
    expect(after.b!.x).toBeLessThan(after.c!.x);
  });
  it("a tall item beside a column of small ones joins the same row on either side", () => {
    // Column a/b; tall t spans both rows with its center level with b's.
    const rowsOf = (tx: number) => {
      const units = [u("a", 100, 0), u("b", 100, 150), u("t", tx, 0, 100, 400)];
      const after = apply(units, tidyMoves(units));
      return { t: after.t!.y, a: after.a!.y, b: after.b!.y };
    };
    const left = rowsOf(-100), right = rowsOf(300);
    expect(left.t).toBe(left.a);
    expect(right.t).toBe(right.a);
    expect(right.b).toBe(left.b);
  });
  it("a 200,000-item row does not overflow min/max", () => {
    const units = Array.from({ length: 200_000 }, (_, k) => u(`n${k}`, k * 2, 0, 1, 1)).concat(u("below", 0, 50, 1, 1));
    expect(tidyMoves(units)).toHaveLength(200_001);
  }, 20_000);
  it("a 20,000-item column tidies quickly", () => {
    const units = Array.from({ length: 20_000 }, (_, k) => u(`n${k}`, 0, k * 150));
    const t0 = performance.now();
    tidyMoves(units);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it("a single clean row stays one row", () => {
    const units = [u("a", 0, 0), u("b", 140, 4), u("c", 280, -3), u("d", 420, 2)];
    const after = apply(units, tidyMoves(units));
    expect(new Set(Object.values(after).map((b) => b.y)).size).toBe(1);
  });
  it("column width follows the widest item in that column", () => {
    const units = [u("a", 0, 0, 200, 50), u("b", 260, 0, 50, 50), u("c", 0, 100, 50, 50), u("d", 100, 100, 50, 50)];
    const after = apply(units, tidyMoves(units, { gap: 10 }));
    expect(after.b!.x).toBe(210);
    expect(after.d!.x).toBe(210);
  });
  it("cols option forces the column count", () => {
    const units = [u("a", 0, 0), u("b", 150, 0), u("c", 300, 0), u("d", 450, 0)];
    const after = apply(units, tidyMoves(units, { cols: 2 }));
    expect(after.c!).toMatchObject({ x: 0, y: 150 });
  });
  it("gap option overrides detection", () => {
    const units = [u("a", 0, 0), u("b", 150, 0)];
    expect(apply(units, tidyMoves(units, { gap: 7 })).b!.x).toBe(107);
  });
});

describe("layoutMoves", () => {
  const chain = () => [u("a", 0, 0), u("b", 30, 300), u("c", 500, 90)];
  const chainEdges: LayoutEdge[] = [{ from: "a", to: "b" }, { from: "b", to: "c" }];

  it("chain A>B>C flows right with 80 between layers", () => {
    const units = chain();
    const { moves, ranks } = layoutMoves(units, chainEdges, { direction: "right" });
    const after = apply(units, moves);
    expect([after.a!.x, after.b!.x, after.c!.x]).toEqual([0, 180, 360]);
    expect([after.a!.y, after.b!.y, after.c!.y]).toEqual([0, 0, 0]);
    expect(Object.fromEntries(ranks)).toEqual({ a: 0, b: 1, c: 2 });
  });
  it("chain flows down", () => {
    const units = chain();
    const after = apply(units, layoutMoves(units, chainEdges, { direction: "down" }).moves);
    expect([after.a!.y, after.b!.y, after.c!.y]).toEqual([0, 180, 360]);
    expect([after.a!.x, after.b!.x, after.c!.x]).toEqual([0, 0, 0]);
  });
  it("tree: parent is centered on its two children", () => {
    const units = [u("p", 0, 0), u("x", 200, 0), u("y", 200, 300)];
    const after = apply(units, layoutMoves(units, [{ from: "p", to: "x" }, { from: "p", to: "y" }], { direction: "right" }).moves);
    const c = (b: LayoutBox) => b.y + b.h / 2;
    expect(c(after.p!)).toBeCloseTo((c(after.x!) + c(after.y!)) / 2);
    expect(after.y!.y - after.x!.y).toBe(140);
  });
  it("diamond: D lands on rank 2 and nothing overlaps", () => {
    const units = [u("a", 0, 0), u("b", 10, 10), u("c", 20, 20), u("d", 30, 30)];
    const edges = [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "d" }, { from: "c", to: "d" }];
    const { moves, ranks } = layoutMoves(units, edges, { direction: "right" });
    expect(ranks.get("d")).toBe(2);
    expect(overlapping(Object.values(apply(units, moves)))).toBe(false);
  });
  it("diamond: D is centered between its two parents", () => {
    const units = [u("a", 0, 0), u("b", 200, 0), u("c", 200, 300), u("d", 400, 0)];
    const edges = [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "d" }, { from: "c", to: "d" }];
    const after = apply(units, layoutMoves(units, edges, { direction: "right" }).moves);
    const c = (b: LayoutBox) => b.y + b.h / 2;
    expect(c(after.d!)).toBeCloseTo((c(after.b!) + c(after.c!)) / 2);
    expect(c(after.a!)).toBeCloseTo(c(after.d!));
  });
  it("a chain below a diamond follows its centered node", () => {
    const units = [u("a", 0, 0), u("b", 200, 0), u("c", 200, 300), u("d", 400, 0), u("e", 600, 0)];
    const edges = [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "d" }, { from: "c", to: "d" }, { from: "d", to: "e" }];
    const after = apply(units, layoutMoves(units, edges, { direction: "down" }).moves);
    expect(after.e!.x).toBe(after.d!.x);
    expect(after.d!.x).toBe((after.b!.x + after.c!.x) / 2);
  });
  it("cycle A>B>A terminates, is deterministic and gives two ranks", () => {
    const units = [u("a", 0, 0), u("b", 300, 0)];
    const edges = [{ from: "a", to: "b" }, { from: "b", to: "a" }];
    const r1 = layoutMoves(units, edges, { direction: "right" });
    const r2 = layoutMoves(units, edges, { direction: "right" });
    expect(r1).toEqual(r2);
    expect(new Set(r1.ranks.values())).toEqual(new Set([0, 1]));
  });
  it("self-edges and duplicate edges are ignored", () => {
    const units = chain();
    const edges = [...chainEdges, { from: "a", to: "a" }, { from: "a", to: "b" }];
    expect(layoutMoves(units, edges, { direction: "right" })).toEqual(layoutMoves(units, chainEdges, { direction: "right" }));
  });
  it("edges to unknown ids are ignored", () => {
    const units = chain();
    const edges = [...chainEdges, { from: "a", to: "zzz" }];
    expect(layoutMoves(units, edges, { direction: "right" })).toEqual(layoutMoves(units, chainEdges, { direction: "right" }));
  });
  it("a source feeding a deep node is pulled next to it", () => {
    const units = [u("a", 0, 0), u("b", 200, 0), u("c", 400, 0), u("s", 0, 300)];
    const { ranks } = layoutMoves(units, [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "s", to: "c" }], { direction: "right" });
    expect(ranks.get("s")).toBe(1);
  });
  it("keeps the first source in place", () => {
    const units = [u("b", 0, 0), u("a", 400, -50)];
    const after = apply(units, layoutMoves(units, [{ from: "a", to: "b" }], { direction: "right" }).moves);
    expect(after.a).toMatchObject({ x: 400, y: -50 });
    expect(after.b).toMatchObject({ x: 580, y: -50 });
  });
  it("two components are stacked across the flow", () => {
    const units = [u("a", 0, 0), u("b", 0, 10), u("c", 0, 20), u("d", 0, 30)];
    const after = apply(units, layoutMoves(units, [{ from: "a", to: "b" }, { from: "c", to: "d" }], { direction: "right" }).moves);
    expect(after.c!.y - after.a!.y).toBe(180);
    expect(overlapping(Object.values(after))).toBe(false);
  });
  it("loose units line up after the graph", () => {
    const units = [u("a", 0, 0), u("b", 0, 10), u("l1", 0, 20), u("l2", 0, 30)];
    const after = apply(units, layoutMoves(units, [{ from: "a", to: "b" }], { direction: "right" }).moves);
    expect(after.l1).toMatchObject({ x: 0, y: 180 });
    expect(after.l2).toMatchObject({ x: 140, y: 180 });
  });
  it("respects the current order inside a layer", () => {
    const units = [u("p", 0, 0), u("x", 300, 500), u("y", 300, -100)];
    const after = apply(units, layoutMoves(units, [{ from: "p", to: "x" }, { from: "p", to: "y" }], { direction: "right" }).moves);
    expect(after.y!.y).toBeLessThan(after.x!.y);
  });
  it("rankGap and nodeGap options", () => {
    const units = [u("p", 0, 0), u("x", 0, 10), u("y", 0, 20)];
    const after = apply(units, layoutMoves(units, [{ from: "p", to: "x" }, { from: "p", to: "y" }], { direction: "right", rankGap: 10, nodeGap: 5 }).moves);
    expect(after.x!.x - after.p!.x).toBe(110);
    expect(Math.abs(after.y!.y - after.x!.y)).toBe(105);
  });
  it("no boxes overlap", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let t = 0; t < 20; t++) {
      const n = 3 + Math.floor(rnd() * 20);
      const units = Array.from({ length: n }, (_, k) => u(`n${k}`, rnd() * 800, rnd() * 800, 40 + rnd() * 160, 40 + rnd() * 120));
      const edges: LayoutEdge[] = Array.from({ length: Math.floor(rnd() * n * 1.5) }, () => ({
        from: `n${Math.floor(rnd() * n)}`, to: `n${Math.floor(rnd() * n)}`,
      }));
      for (const direction of ["right", "down"] as const) {
        const after = apply(units, layoutMoves(units, edges, { direction }).moves);
        expect(overlapping(Object.values(after))).toBe(false);
      }
    }
  });
  it("same input gives the same output twice", () => {
    const units = chain();
    expect(layoutMoves(units, chainEdges, { direction: "down" })).toEqual(layoutMoves(units, chainEdges, { direction: "down" }));
  });
  it("500 nodes / 800 edges finish within 200 ms", () => {
    const units = Array.from({ length: 500 }, (_, k) => u(`n${k}`, (k % 25) * 150, Math.floor(k / 25) * 150));
    const edges = Array.from({ length: 800 }, (_, k) => ({ from: `n${k % 500}`, to: `n${(k * 7 + 13) % 500}` }));
    const t0 = performance.now();
    layoutMoves(units, edges, { direction: "right" });
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it("2,000-node chain does not overflow the stack", () => {
    const units = Array.from({ length: 2000 }, (_, k) => u(`n${k}`, k, 0));
    const edges = units.slice(1).map((x, k) => ({ from: `n${k}`, to: x.id }));
    const { ranks } = layoutMoves(units, edges, { direction: "down" });
    expect(ranks.get("n1999")).toBe(1999);
  });
});

describe("flowSides", () => {
  it("right is right/left, down is bottom/top", () => {
    expect(flowSides("right")).toEqual({ out: "right", in: "left" });
    expect(flowSides("down")).toEqual({ out: "bottom", in: "top" });
  });
});
