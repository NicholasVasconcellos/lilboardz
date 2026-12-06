import { describe, expect, it } from "vitest";
import { clampCenter, edgeScroll, slideFor } from "./toolbarDrag";

describe("edgeScroll", () => {
  it("scrolls left near the left edge and right near the right edge, faster closer in", () => {
    expect(edgeScroll(150, 0, 300)).toBe(0);
    expect(edgeScroll(30, 0, 300)).toBeLessThan(0);
    expect(edgeScroll(2, 0, 300)).toBeLessThan(edgeScroll(30, 0, 300));
    expect(edgeScroll(270, 0, 300)).toBeGreaterThan(0);
    expect(edgeScroll(299, 0, 300)).toBeGreaterThan(edgeScroll(270, 0, 300));
    expect(edgeScroll(-50, 0, 300)).toBe(-14); // capped
  });
  it("does nothing on a bar too short for two zones", () => {
    expect(edgeScroll(5, 0, 60)).toBe(0);
  });
});

describe("clampCenter", () => {
  it("keeps the centre unless the menu would leave the screen", () => {
    expect(clampCenter(160, 220, 1000)).toBe(160);
    expect(clampCenter(20, 220, 320)).toBe(118);
    expect(clampCenter(310, 220, 320)).toBe(202);
  });
  it("centres on the screen when the menu is wider than it", () => {
    expect(clampCenter(10, 220, 200)).toBe(100);
  });
});

describe("slideFor past the last item (the bar's tail)", () => {
  it("moves right when an item comes in from the tray, left when one leaves", () => {
    expect(slideFor(5, null, 2)).toBe(1);
    expect(slideFor(5, null, null)).toBe(0);
    expect(slideFor(5, 1, null)).toBe(-1);
    expect(slideFor(5, 1, 3)).toBe(0);
  });
});
