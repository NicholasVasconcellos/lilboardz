import { describe, expect, it } from "vitest";
import { facingSide, facingSides, orderNodes, planConnections, type ConnectNode } from "./connect";

const sq = { x: 0, y: 0, w: 100, h: 100 };
const node = (id: string, x: number, y: number, w = 100, h = 100, rotation = 0): ConnectNode => ({ id, box: { x, y, w, h }, rotation });

describe("facingSide", () => {
  it("point right of a square faces right; left, top, bottom likewise", () => {
    expect(facingSide(sq, 0, { x: 300, y: 50 })).toBe("right");
    expect(facingSide(sq, 0, { x: -300, y: 50 })).toBe("left");
    expect(facingSide(sq, 0, { x: 50, y: -300 })).toBe("top");
    expect(facingSide(sq, 0, { x: 50, y: 300 })).toBe("bottom");
  });
  it("wide box only faces sideways when the point is really to its side", () => {
    const wide = { x: 0, y: 0, w: 400, h: 50 };
    // 150 right of center but 100 below: relative to the box aspect it is below.
    expect(facingSide(wide, 0, { x: 350, y: 125 })).toBe("bottom");
    expect(facingSide(wide, 0, { x: 900, y: 25 })).toBe("right");
  });
  it("follows the shape's rotation", () => {
    // Rotated 90° clockwise: a point to the page right lies above the box in its own frame.
    expect(facingSide(sq, Math.PI / 2, { x: 300, y: 50 })).toBe("top");
  });
  it("zero-size box does not divide by zero", () => {
    expect(facingSide({ x: 0, y: 0, w: 0, h: 0 }, 0, { x: 5, y: 1 })).toBe("right");
    expect(facingSide({ x: 0, y: 0, w: 0, h: 0 }, 0, { x: 0, y: 0 })).toBe("right");
  });
});

describe("facingSides", () => {
  it("side-by-side gives right/left; stacked gives bottom/top; diagonal gives a pair", () => {
    expect(facingSides(node("a", 0, 0), node("b", 300, 0))).toEqual({ from: "right", to: "left" });
    expect(facingSides(node("a", 0, 0), node("b", 0, 300))).toEqual({ from: "bottom", to: "top" });
    const d = facingSides(node("a", 0, 0), node("b", 300, 200));
    expect(d).toEqual({ from: "right", to: "left" });
  });
  it("concentric boxes never return the same side twice", () => {
    const s = facingSides(node("a", 0, 0), node("b", 25, 25, 50, 50));
    expect(s.from).not.toBe(s.to);
  });
});

describe("orderNodes", () => {
  it("a row sorts left to right; a column top to bottom", () => {
    expect(orderNodes([node("c", 600, 0), node("a", 0, 10), node("b", 300, -10)]).map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(orderNodes([node("c", 0, 600), node("a", 10, 0), node("b", -10, 300)]).map((n) => n.id)).toEqual(["a", "b", "c"]);
  });
  it("diagonal uses the wider spread relative to node size; ties break on the other axis then id", () => {
    // Tall nodes spread 300 in both axes: relative to height the y spread is smaller, so order by x.
    const tall = [node("b", 300, 0, 100, 400), node("a", 0, 300, 100, 400)];
    expect(orderNodes(tall).map((n) => n.id)).toEqual(["a", "b"]);
    const same = [node("z", 0, 0), node("y", 0, 0), node("x", 300, 0)];
    expect(orderNodes(same).map((n) => n.id)).toEqual(["y", "z", "x"]);
  });
  it("does not mutate its input", () => {
    const input = [node("b", 300, 0), node("a", 0, 0)];
    orderNodes(input);
    expect(input.map((n) => n.id)).toEqual(["b", "a"]);
  });
});

describe("planConnections", () => {
  const abc = [node("a", 0, 0), node("b", 300, 0), node("c", 600, 0)];
  it("3 nodes make 2 links in order", () => {
    const p = planConnections(abc, []);
    expect(p.create).toEqual([
      { from: "a", to: "b", fromSide: "right", toSide: "left" },
      { from: "b", to: "c", fromSide: "right", toSide: "left" },
    ]);
    expect(p.skipped).toEqual([]);
  });
  it("skips a pair linked in either direction and reports the existing arrow", () => {
    const p = planConnections(abc, [{ arrowId: "x1", from: "b", to: "a" }, { arrowId: "x2", from: "b", to: "c" }]);
    expect(p.create).toEqual([]);
    expect(p.skipped).toEqual([{ from: "a", to: "b", existing: "x1" }, { from: "b", to: "c", existing: "x2" }]);
  });
  it("fewer than 2 nodes gives an empty plan", () => {
    expect(planConnections([abc[0]!], [])).toEqual({ create: [], skipped: [] });
    expect(planConnections([], [])).toEqual({ create: [], skipped: [] });
  });
});
