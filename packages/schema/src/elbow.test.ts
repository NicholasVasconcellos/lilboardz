import { describe, expect, it } from "vitest";
import {
  ELBOW_STUB, anchorDirection, beginSegmentDrag, cardinal, elbowLayout, laneIsX, lanesFromPage, lanesFromRoute, lanesToPage,
  manualRouteFits, mapLanes, routeFromLanes, type Pt,
} from "./elbow";

const R = { x: 1, y: 0 }, L = { x: -1, y: 0 }, U = { x: 0, y: -1 }, D = { x: 0, y: 1 };

/** Every segment axis-aligned; leaves `a` along `da`, enters `b` against `db`. */
function check(route: Pt[], da?: Pt, db?: Pt) {
  for (let i = 1; i < route.length; i++) {
    const p = route[i - 1]!, q = route[i]!;
    expect(Math.abs(p.x - q.x) < 1e-9 || Math.abs(p.y - q.y) < 1e-9).toBe(true);
  }
  const dir = (p: Pt, q: Pt) => cardinal({ x: q.x - p.x, y: q.y - p.y });
  if (da) expect(dir(route[0]!, route[1]!)).toEqual(da);
  if (db) expect(dir(route[route.length - 1]!, route[route.length - 2]!)).toEqual(db);
}

describe("elbowLayout", () => {
  it("free ends keep the dominant-axis route", () => {
    const { route, seg, axis } = elbowLayout({ x: 0, y: 0 }, { x: 100, y: 40 }, 0);
    expect(route).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 40 }]);
    expect([seg, axis]).toEqual([1, "x"]);
    expect(elbowLayout({ x: 0, y: 0 }, { x: 100, y: 0 }, 0).seg).toBe(-1);
  });

  it("facing sides: Z through the middle, bend clamped to the stubs", () => {
    const a = { x: 0, y: 0 }, b = { x: 200, y: 80 };
    const r = elbowLayout(a, b, 0, R, L);
    expect(r.route).toEqual([a, { x: 100, y: 0 }, { x: 100, y: 80 }, b]);
    check(r.route, R, L);
    expect(elbowLayout(a, b, 500, R, L).route[1]!.x).toBe(200 - ELBOW_STUB);
  });

  it("top to bottom goes vertical first", () => {
    const a = { x: 0, y: 0 }, b = { x: 300, y: -200 };
    const r = elbowLayout(a, b, 0, U, D);
    check(r.route, U, D);
    expect(r.route[1]).toEqual({ x: 0, y: -100 });
    expect(r.axis).toBe("y");
  });

  it("same-facing sides make a U beyond both", () => {
    const a = { x: 0, y: 0 }, b = { x: 300, y: -40 };
    const r = elbowLayout(a, b, 0, U, U);
    check(r.route, U, U);
    expect(r.route[1]!.y).toBe(-40 - ELBOW_STUB);
  });

  it("target behind: out, across, back in", () => {
    const a = { x: 0, y: 0 }, b = { x: -100, y: 200 };
    const r = elbowLayout(a, b, 0, R, L);
    expect(r.route).toHaveLength(6);
    check(r.route, R, L);
    expect([r.seg, r.axis]).toEqual([2, "y"]);
  });

  it("perpendicular sides: L when both stubs fit, else around", () => {
    const l = elbowLayout({ x: 0, y: 0 }, { x: 100, y: 100 }, 0, R, U);
    expect(l.route).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
    expect(l.seg).toBe(-1);
    check(l.route, R, U);
    const around = elbowLayout({ x: 0, y: 0 }, { x: 100, y: 100 }, 0, R, D);
    expect(around.route).toHaveLength(5);
    check(around.route, R, D);
  });

  it("one bound end leaves along its side", () => {
    const r = elbowLayout({ x: 0, y: 0 }, { x: 100, y: 100 }, 0, U);
    check(r.route, U);
    const rev = elbowLayout({ x: 100, y: 100 }, { x: 0, y: 0 }, 0, undefined, U);
    check(rev.route, undefined, U);
    expect(rev.route[0]).toEqual({ x: 100, y: 100 });
  });

  it("every side pair routes orthogonally out and in", () => {
    const dirs = [R, L, U, D];
    for (const da of dirs) for (const db of dirs) for (const b of [{ x: 200, y: 90 }, { x: -150, y: 60 }, { x: 30, y: -220 }]) {
      check(elbowLayout({ x: 0, y: 0 }, b, 0, da, db).route, da, db);
    }
  });
});

describe("going around bound shapes", () => {
  /** True if any segment passes through the box's interior. */
  const crosses = (route: Pt[], b: { x: number; y: number; w: number; h: number }) => {
    for (let i = 1; i < route.length; i++) {
      const p = route[i - 1]!, q = route[i]!;
      const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
      if (x1 > b.x + 1 && x0 < b.x + b.w - 1 && y1 > b.y + 1 && y0 < b.y + b.h - 1) return true;
    }
    return false;
  };
  const A = { x: 0, y: 0, w: 100, h: 60 };

  it("aligned same-facing sides detour around the farther shape", () => {
    const B = { x: 200, y: 0, w: 100, h: 60 };
    // A right-mid to B right-mid, level: a plain U would run back through B.
    const a = { x: 106, y: 30 }, b = { x: 306, y: 30 };
    const r = elbowLayout(a, b, 0, R, R, { a: A, b: B });
    check(r.route, R, R);
    expect(crosses(r.route, A)).toBe(false);
    expect(crosses(r.route, B)).toBe(false);
    const rev = elbowLayout(b, a, 0, R, R, { a: B, b: A });
    check(rev.route, R, R);
    expect(crosses(rev.route, B)).toBe(false);
  });

  it("behind at the same height goes above or below both shapes", () => {
    const B = { x: -300, y: 0, w: 100, h: 60 };
    const a = { x: 106, y: 30 }, b = { x: -306, y: 30 };
    const r = elbowLayout(a, b, 0, R, L, { a: A, b: B });
    check(r.route, R, L);
    expect(crosses(r.route, A)).toBe(false);
    expect(crosses(r.route, B)).toBe(false);
  });

  it("behind with stacked shapes runs through the gap between them", () => {
    const A2 = { x: -40, y: -40, w: 80, h: 80 };
    const B = { x: -54, y: 50, w: 80, h: 80 };
    const r = elbowLayout({ x: 46, y: 0 }, { x: -60, y: 90 }, 0, R, L, { a: A2, b: B });
    check(r.route, R, L);
    expect(r.route[2]!.y).toBe(45);
    expect(crosses(r.route, A2)).toBe(false);
    expect(crosses(r.route, B)).toBe(false);
  });

  it("a loop between opposite sides of one shape goes around it", () => {
    const r = elbowLayout({ x: 106, y: 30 }, { x: -6, y: 30 }, 0, R, L, { a: A, b: A });
    check(r.route, R, L);
    expect(crosses(r.route, A)).toBe(false);
  });

  it("a loop between the same side of one shape stays a small U", () => {
    const r = elbowLayout({ x: 106, y: 10 }, { x: 106, y: 50 }, 0, R, R, { a: A, b: A });
    expect(r.route).toHaveLength(4);
    expect(crosses(r.route, A)).toBe(false);
  });
});

describe("anchorDirection", () => {
  it("points out of the anchor's side, following rotation", () => {
    expect(anchorDirection({ x: 0.5, y: 0 })).toEqual(U);
    expect(anchorDirection({ x: 1, y: 0.5 })).toEqual(R);
    expect(anchorDirection({ x: 1, y: 0.5 }, Math.PI / 2)).toEqual(D);
    // Measured in px: near the top edge of a wide box is "up", though x is further from the centre.
    expect(anchorDirection({ x: 0.9, y: 0.1 }, 0, 400, 60)).toEqual(U);
  });
});

describe("manual routes", () => {
  const a = { x: 0, y: 0 }, b = { x: 200, y: 100 };

  it("round-trips every automatic layout", () => {
    const dirs = [R, L, U, D];
    for (const da of dirs) for (const db of dirs) for (const end of [b, { x: -150, y: 60 }, { x: 30, y: -220 }]) {
      const route = elbowLayout(a, end, 0, da, db).route;
      const m = lanesFromRoute(route);
      expect(m).not.toBeNull();
      expect(routeFromLanes(a, end, m!)).toEqual(route);
    }
  });

  it("dragging an inner segment moves only its lane; neighbours stretch", () => {
    const route = elbowLayout(a, b, 0, R, L).route; // Z with a vertical middle at x=100
    const d = beginSegmentDrag(route, 1)!;
    expect(d.lane).toBe(0);
    expect(laneIsX(d.route.axis, d.lane)).toBe(true);
    const lanes = [...d.route.lanes];
    lanes[d.lane] = 140;
    const r = routeFromLanes(a, b, { axis: d.route.axis, lanes });
    expect(r).toEqual([a, { x: 140, y: 0 }, { x: 140, y: 100 }, b]);
    // Ends move (shapes moved): the lane stays, first/last segments stretch.
    expect(routeFromLanes({ x: 0, y: 40 }, { x: 260, y: 100 }, { axis: d.route.axis, lanes })[1]).toEqual({ x: 140, y: 40 });
  });

  it("dragging the first or last segment adds a jog at that end", () => {
    const route = elbowLayout(a, b, 0, R, L).route;
    const first = beginSegmentDrag(route, 0)!;
    const l1 = [...first.route.lanes];
    l1[first.lane] = -30;
    const r1 = routeFromLanes(a, b, { axis: first.route.axis, lanes: l1 });
    expect(r1[0]).toEqual(a);
    expect(r1[1]).toEqual({ x: ELBOW_STUB, y: 0 }); // still leaves a to the right
    expect(r1[2]).toEqual({ x: ELBOW_STUB, y: -30 });
    check(r1, R, L);
    const last = beginSegmentDrag(route, 2)!;
    const l2 = [...last.route.lanes];
    l2[last.lane] = 150;
    const r2 = routeFromLanes(a, b, { axis: last.route.axis, lanes: l2 });
    expect(r2[r2.length - 1]).toEqual(b);
    expect(r2[r2.length - 2]).toEqual({ x: 200 - ELBOW_STUB, y: 100 });
    check(r2, R, L);
  });

  it("a single straight run gets a jog at both ends", () => {
    const d = beginSegmentDrag([{ x: 0, y: 0 }, { x: 200, y: 0 }], 0)!;
    const lanes = [...d.route.lanes];
    lanes[d.lane] = 50;
    const r = routeFromLanes({ x: 0, y: 0 }, { x: 200, y: 0 }, { axis: d.route.axis, lanes });
    check(r, R, L);
    expect(r.some((p) => p.y === 50)).toBe(true);
  });

  it("only applies while the ends still leave/enter on matching axes", () => {
    const m = lanesFromRoute(elbowLayout(a, b, 0, R, L).route)!;
    expect(manualRouteFits(m, R, L)).toBe(true);
    expect(manualRouteFits(m, U, L)).toBe(false);
    expect(manualRouteFits(m, R, D)).toBe(false);
    expect(manualRouteFits(m)).toBe(true);
  });

  it("converts lanes between page and arrow-relative coordinates", () => {
    const m = { axis: "x" as const, lanes: [100, 50, 120] };
    const rel = lanesFromPage(m, { x: 10, y: 20 });
    expect(rel.lanes).toEqual([90, 30, 110]);
    expect(lanesToPage(rel, { x: 10, y: 20 })).toEqual(m);
    expect(mapLanes(m, (x) => -x, (y) => y * 2).lanes).toEqual([-100, 100, -120]);
  });
});
