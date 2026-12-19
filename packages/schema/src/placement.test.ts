import { describe, expect, it } from "vitest";
import { boxesOverlap, placeBase, placeNext, placeReach, slotNeighbor, PLACE_FORK_SLOTS, type PlaceBox } from "./placement";

const src: PlaceBox = { x: 0, y: 0, w: 100, h: 60 };
const sides = ["top", "right", "bottom", "left"] as const;
const contains = (o: PlaceBox, i: PlaceBox) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;

describe("placement", () => {
  it("placeBase puts the slot beside src, centred, for all four sides", () => {
    expect(placeBase(src, "right")).toEqual({ x: 180, y: 0, w: 100, h: 60 });
    expect(placeBase(src, "left")).toEqual({ x: -180, y: 0, w: 100, h: 60 });
    expect(placeBase(src, "bottom")).toEqual({ x: 0, y: 140, w: 100, h: 60 });
    expect(placeBase(src, "top")).toEqual({ x: 0, y: -140, w: 100, h: 60 });
  });

  it("chain: free slot is src + size + gap", () => {
    expect(placeNext(src, "right", [])).toEqual({ x: 180, y: 0, w: 100, h: 60 });
    expect(placeNext(src, "top", [])).toEqual({ x: 0, y: -140, w: 100, h: 60 });
  });

  it("chain: steps past blockers in the same direction", () => {
    expect(placeNext(src, "right", [{ x: 180, y: 0, w: 100, h: 60 }]).x).toBe(360);
  });

  it("chain: boxes that only touch do not block", () => {
    expect(boxesOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(placeNext(src, "right", [{ x: 280, y: 0, w: 50, h: 60 }]).x).toBe(180);
  });

  it("chain: gives up after 10 steps and returns the 11th slot", () => {
    const wall = [{ x: 100, y: -1000, w: 100_000, h: 2000 }];
    expect(placeNext(src, "right", wall).x).toBe(180 + 10 * 180);
  });

  it("fork: first child takes the chain slot", () => {
    expect(placeNext(src, "right", [], { mode: "fork" })).toEqual(placeBase(src, "right"));
  });

  it("fork: later children stack on the cross axis half a gap apart", () => {
    const occ: PlaceBox[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 3; i++) {
      const b = placeNext(src, "right", occ, { mode: "fork" });
      ys.push(b.y);
      expect(b.x).toBe(180);
      occ.push(b);
    }
    expect(ys).toEqual([0, 100, 200]);
    const occ2: PlaceBox[] = [];
    const xs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const b = placeNext(src, "bottom", occ2, { mode: "fork" });
      xs.push(b.x);
      occ2.push(b);
    }
    expect(xs).toEqual([0, 140, 280]);
  });

  it("fork: skips an occupied slot and fills a hole left by a removed child", () => {
    const occ = [placeBase(src, "right"), { x: 180, y: 200, w: 100, h: 60 }];
    expect(placeNext(src, "right", occ, { mode: "fork" }).y).toBe(100);
  });

  it("fork: falls back to the chain result when all 20 slots are taken", () => {
    const occ = [{ x: 180, y: -10, w: 100, h: PLACE_FORK_SLOTS * 100 + 20 }];
    expect(placeNext(src, "right", occ, { mode: "fork" })).toEqual(placeNext(src, "right", occ));
  });

  it("size option places a different-sized box centred on src", () => {
    expect(placeBase(src, "right", { size: { w: 40, h: 20 } })).toEqual({ x: 180, y: 20, w: 40, h: 20 });
    expect(placeBase(src, "bottom", { size: { w: 40, h: 20 } })).toEqual({ x: 30, y: 140, w: 40, h: 20 });
  });

  it("placeReach contains every slot placeNext can return (chain and fork, four sides)", () => {
    for (const dir of sides) {
      for (const mode of ["chain", "fork"] as const) {
        const reach = placeReach(src, dir, { mode });
        const wall = [{ x: -1e6, y: -1e6, w: 2e6, h: 2e6 }];
        expect(contains(reach, placeNext(src, dir, [], { mode }))).toBe(true);
        expect(contains(reach, placeNext(src, dir, wall, { mode }))).toBe(true);
        // every fork slot
        const occ: PlaceBox[] = [];
        for (let i = 0; i < PLACE_FORK_SLOTS; i++) {
          const b = placeNext(src, dir, occ, { mode });
          expect(contains(reach, b)).toBe(true);
          occ.push(b);
        }
      }
    }
  });

  it("slotNeighbor returns the only box in the base slot, null for none or several", () => {
    const a = { x: 190, y: 10, w: 50, h: 30, id: "a" };
    const b = { x: 230, y: 10, w: 40, h: 30, id: "b" };
    expect(slotNeighbor(src, "right", [a])).toBe(a);
    expect(slotNeighbor(src, "right", [])).toBeNull();
    expect(slotNeighbor(src, "right", [a, b])).toBeNull();
    expect(slotNeighbor(src, "left", [a])).toBeNull();
  });
});
