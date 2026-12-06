import { describe, expect, it } from "vitest";
import { arrowEndAim, arrowEndBox, arrowEndReach, arrowEndSide, boxAtArrowEnd, routeAim, sideMidpoint, sourceBoxFor } from "./arrowEnd";
import { elbowLayout } from "./elbow";
import { OPPOSITE_SIDE } from "./connect";
import { PLACE_GAP, placeNext } from "./placement";
import { CONNECTION_SIDES } from "./index";

const a = { x: 0, y: 0 }, b = { x: 200, y: 50 };

describe("arrowEndAim", () => {
  it("straight returns the other end for each terminal", () => {
    expect(arrowEndAim("straight", a, b, 0, "end")).toEqual(a);
    expect(arrowEndAim(undefined, a, b, 0, "start")).toEqual(b);
  });

  it("elbow returns the last corner before the tip", () => {
    const route = elbowLayout(a, b, 0).route;
    expect(arrowEndAim("elbow", a, b, 0, "end")).toEqual(route[route.length - 2]);
    expect(arrowEndAim("elbow", a, b, 0, "start")).toEqual(route[1]);
  });

  it("routeAim: nearest route point apart from the tip; repeated tip points are skipped", () => {
    const route = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 100 }];
    expect(routeAim(route, "end")).toEqual({ x: 0, y: 100 });
    expect(routeAim(route, "start")).toEqual({ x: 0, y: 100 });
    expect(routeAim([{ x: 5, y: 5 }, { x: 5, y: 5 }], "end")).toEqual({ x: 5, y: 5 });
  });

  it("curved aims from the control point (default and explicit bend)", () => {
    const p = { x: 200, y: 0 };
    // Default: offset len/4 from the chord, control point at twice that.
    expect(arrowEndAim("curved", a, p, 0, "end")).toEqual({ x: 100, y: 100 });
    expect(arrowEndAim("curved", a, p, -30, "start")).toEqual({ x: 100, y: -60 });
    // Degenerate chord: falls back to the other end.
    expect(arrowEndAim("curved", a, { x: 0.5, y: 0 }, 0, "end")).toEqual(a);
  });
});

describe("arrowEndSide", () => {
  it("right/left/top/bottom, diagonal picks the dominant axis, tie is horizontal", () => {
    const o = { x: 0, y: 0 };
    expect(arrowEndSide(o, { x: 10, y: 0 })).toBe("right");
    expect(arrowEndSide(o, { x: -10, y: 0 })).toBe("left");
    expect(arrowEndSide(o, { x: 0, y: -10 })).toBe("top");
    expect(arrowEndSide(o, { x: 0, y: 10 })).toBe("bottom");
    expect(arrowEndSide(o, { x: 3, y: 10 })).toBe("bottom");
    expect(arrowEndSide(o, { x: -10, y: 3 })).toBe("left");
    expect(arrowEndSide(o, { x: 10, y: 10 })).toBe("right");
  });

  it("degenerate defaults to right for end and left for start", () => {
    expect(arrowEndSide(a, a, "end")).toBe("right");
    expect(arrowEndSide(a, a, "start")).toBe("left");
  });
});

describe("boxAtArrowEnd", () => {
  it("facing-side midpoint equals the tip for all four sides", () => {
    const tip = { x: 37, y: -12 };
    for (const side of CONNECTION_SIDES) {
      const box = boxAtArrowEnd(tip, side, { w: 120, h: 80 });
      expect(sideMidpoint(box, OPPOSITE_SIDE[side])).toEqual(tip);
      expect({ w: box.w, h: box.h }).toEqual({ w: 120, h: 80 });
    }
  });
});

describe("sourceBoxFor + placeNext", () => {
  it("first candidate is the tip box; a blocker steps it by size + gap", () => {
    const tip = { x: 100, y: 0 }, size = { w: 100, h: 60 };
    for (const side of CONNECTION_SIDES) {
      const first = boxAtArrowEnd(tip, side, size);
      expect(placeNext(sourceBoxFor(first, side, PLACE_GAP), side, [])).toEqual(first);
      expect(arrowEndBox(tip, side, size, [])).toEqual(first);
    }
    const first = boxAtArrowEnd(tip, "right", size);
    const blocked = arrowEndBox(tip, "right", size, [{ x: 110, y: -10, w: 20, h: 20 }]);
    expect(blocked).toEqual({ ...first, x: first.x + size.w + PLACE_GAP });
    const up = arrowEndBox(tip, "top", size, [{ x: 90, y: -20, w: 20, h: 20 }]);
    expect(up.y).toBe(-size.h - (size.h + PLACE_GAP));
  });

  it("arrowEndReach covers every candidate", () => {
    const tip = { x: 0, y: 0 }, size = { w: 100, h: 60 };
    const r = arrowEndReach(tip, "right", size);
    expect(r.x).toBe(0);
    expect(r.x + r.w).toBeGreaterThanOrEqual(10 * (size.w + PLACE_GAP) + size.w);
  });
});
