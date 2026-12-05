import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYOUT, TOOLBAR_ITEMS, TOOLBAR_KEY, ToolbarLayoutStore, hiddenItems, hideItem, isDefault, moveItem, normalizeLayout,
  parseLayout, showItem, visibleItems,
} from "./toolbarLayout";
import { slideFor, targetIndex } from "../ui/toolbarDrag";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
const def = () => normalizeLayout(DEFAULT_LAYOUT);

describe("toolbar layout", () => {
  it("falls back to the default on bad data", () => {
    for (const raw of [null, "", "{nope", "42", "null", JSON.stringify({ order: "x", hidden: 3 })]) {
      expect(parseLayout(raw)).toEqual({ order: [...TOOLBAR_ITEMS], hidden: [] });
    }
  });

  it("drops unknown and repeated ids, never hides select", () => {
    const l = parseLayout(JSON.stringify({ order: ["pen", "hand", "hand", "select", 7], hidden: ["select", "nope", "hand", "hand"] }));
    expect(l.order.indexOf("hand")).toBeLessThan(l.order.indexOf("select"));
    expect(l.order).toHaveLength(TOOLBAR_ITEMS.length);
    expect(l.hidden).toEqual(["hand"]);
  });

  it("adds items the stored layout doesn't know after their default neighbour", () => {
    const stored = { order: TOOLBAR_ITEMS.filter((x) => x !== "eraser").reverse(), hidden: [] };
    const l = normalizeLayout(stored);
    expect(l.order.indexOf("eraser")).toBe(l.order.indexOf("draw") + 1);
  });

  it("moves among visible items, keeping hidden ones in place", () => {
    let l = hideItem(def(), "hand");
    l = moveItem(l, "comment", 0);
    expect(visibleItems(l)[0]).toBe("comment");
    expect(l.hidden).toEqual(["hand"]);
    l = moveItem(l, "comment", 99);
    expect(visibleItems(l).at(-1)).toBe("comment");
    l = moveItem(l, "comment", -5);
    expect(visibleItems(l)[0]).toBe("comment");
    const before = def();
    moveItem(before, "text", 0);
    expect(before).toEqual(def()); // no mutation
  });

  it("forward and backward moves land on the slot asked", () => {
    const v = visibleItems(moveItem(def(), "select", 2));
    expect(v.slice(0, 4)).toEqual(["hand", "sticky", "select", "text"]);
    const w = visibleItems(moveItem(def(), "text", 1));
    expect(w.slice(0, 4)).toEqual(["select", "text", "hand", "sticky"]);
  });

  it("hides and shows", () => {
    let l = hideItem(def(), "eraser");
    expect(hideItem(l, "eraser")).toBe(l);
    expect(hideItem(l, "select")).toBe(l);
    expect(hiddenItems(l)).toEqual(["eraser"]);
    expect(visibleItems(l)).not.toContain("eraser");
    l = showItem(l, "eraser", 1);
    expect(visibleItems(l)[1]).toBe("eraser");
    expect(l.hidden).toEqual([]);
    expect(visibleItems(showItem(hideItem(def(), "text"), "text")).at(-1)).toBe("text");
  });

  it("knows the default", () => {
    expect(isDefault(def())).toBe(true);
    expect(isDefault(hideItem(def(), "frame"))).toBe(false);
    expect(isDefault(moveItem(def(), "frame", 0))).toBe(false);
  });

  it("store persists, reloads, resets and skips no-op writes", () => {
    const s = mem();
    const a = new ToolbarLayoutStore(s);
    let calls = 0;
    a.subscribe(() => calls++);
    a.update((l) => hideItem(l, "frame"));
    a.update((l) => hideItem(l, "frame"));
    expect(calls).toBe(1);
    expect(JSON.parse(s.m.get(TOOLBAR_KEY)!).hidden).toEqual(["frame"]);
    expect(new ToolbarLayoutStore(s).get().hidden).toEqual(["frame"]);
    a.reset();
    expect(isDefault(a.get())).toBe(true);
    expect(calls).toBe(2);
  });

  it("store works without storage or when storage throws", () => {
    const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
    const a = new ToolbarLayoutStore(bad);
    a.update((l) => hideItem(l, "hand"));
    expect(a.get().hidden).toEqual(["hand"]);
    const b = new ToolbarLayoutStore(null);
    b.update((l) => moveItem(l, "text", 0));
    expect(visibleItems(b.get())[0]).toBe("text");
  });
});

describe("toolbar drag maths", () => {
  it("drop slot counts items left of the centre", () => {
    expect(targetIndex(0, [])).toBe(0);
    expect(targetIndex(50, [20, 70, 120])).toBe(1);
    expect(targetIndex(500, [20, 70, 120])).toBe(3);
  });

  it("siblings slide out of the way", () => {
    // A dragged from 0 to 2: B, C slide left.
    expect([1, 2, 3].map((k) => slideFor(k, 0, 2))).toEqual([-1, -1, 0]);
    // D dragged from 3 to 1: B, C slide right.
    expect([0, 1, 2].map((k) => slideFor(k, 3, 1))).toEqual([0, 1, 1]);
    // Leaving the bar: everything after closes the gap.
    expect([0, 2, 3].map((k) => slideFor(k, 1, null))).toEqual([0, -1, -1]);
    // Coming in from the tray at slot 2.
    expect([0, 1, 2, 3].map((k) => slideFor(k, null, 2))).toEqual([0, 0, 1, 1]);
    expect(slideFor(1, null, null)).toBe(0);
  });
});
