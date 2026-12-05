import { describe, expect, it } from "vitest";
import { ELBOW_STUB, anchorDirection, cardinal, elbowLayout, type Pt } from "./elbow";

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

describe("anchorDirection", () => {
  it("points out of the anchor's side, following rotation", () => {
    expect(anchorDirection({ x: 0.5, y: 0 })).toEqual(U);
    expect(anchorDirection({ x: 1, y: 0.5 })).toEqual(R);
    expect(anchorDirection({ x: 1, y: 0.5 }, Math.PI / 2)).toEqual(D);
  });
});
