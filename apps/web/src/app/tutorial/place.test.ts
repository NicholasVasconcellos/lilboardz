import { describe, expect, it } from "vitest";
import { placeCard } from "./place";

const vp = { w: 1200, h: 800 };
const card = { w: 320, h: 200 };
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("placeCard", () => {
  it("never overlaps the anchor and stays in the viewport", () => {
    const anchors = [
      { x: 100, y: 100, w: 80, h: 60 }, { x: 1000, y: 300, w: 120, h: 80 }, { x: 500, y: 700, w: 300, h: 50 },
      { x: 560, y: 360, w: 80, h: 80 }, { x: 10, y: 10, w: 40, h: 40 },
    ];
    for (const a of anchors) {
      const p = placeCard(a, card, vp);
      const box = { x: p.x, y: p.y, ...card };
      if (p.side !== "dock") expect(overlaps(box, a), JSON.stringify(a)).toBe(false);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + card.w).toBeLessThanOrEqual(vp.w);
      expect(p.y + card.h).toBeLessThanOrEqual(vp.h);
    }
  });

  it("prefers the right side, and top for toolbar anchors", () => {
    expect(placeCard({ x: 200, y: 300, w: 80, h: 60 }, card, vp).side).toBe("right");
    expect(placeCard({ x: 500, y: 740, w: 200, h: 44 }, card, vp, { prefer: ["top"] }).side).toBe("top");
  });

  it("falls back to dock when nothing fits or there is no anchor", () => {
    expect(placeCard(null, card, vp)).toEqual({ x: vp.w - card.w - 12, y: 64, side: "dock" });
    expect(placeCard({ x: 0, y: 0, w: 1200, h: 800 }, card, vp).side).toBe("dock");
  });

  it("narrow viewport docks at the top", () => {
    expect(placeCard({ x: 100, y: 300, w: 40, h: 40 }, card, { w: 400, h: 800 })).toEqual({ x: 8, y: 64, side: "dock" });
  });

  it("keeps clear of avoid boxes, and docks top left when a side panel covers the top right", () => {
    const anchor = { x: 200, y: 100, w: 600, h: 44 };
    const sel = { x: 400, y: 200, w: 200, h: 140 };
    const p = placeCard(anchor, card, vp, { avoid: [sel] });
    expect(overlaps({ x: p.x, y: p.y, ...card }, sel)).toBe(false);
    const panel = { x: 860, y: 60, w: 340, h: 700 };
    expect(placeCard(null, card, vp, { avoid: [panel] })).toEqual({ x: 12, y: 64, side: "dock" });
  });
});
