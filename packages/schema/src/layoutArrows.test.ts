import { describe, expect, it } from "vitest";
import { SIDE_ANCHORS } from "./index";
import { LAYOUT_SIDE_ANCHORS, layoutArrowPlan, layoutArrows, onSideMidpoint, type LayoutBinding } from "./layoutArrows";

const bind = (id: string, fromId: string, terminal: "start" | "end", toId: string, anchor = { x: 0.5, y: 0.5 }, isPrecise = true): LayoutBinding =>
  ({ id, fromId, toId, terminal, normalizedAnchor: anchor, isPrecise });

describe("layoutArrows", () => {
  it("side anchors match SIDE_ANCHORS", () => {
    expect(LAYOUT_SIDE_ANCHORS).toEqual(SIDE_ANCHORS);
    expect(onSideMidpoint({ x: 1, y: 0.5 })).toBe(true);
    expect(onSideMidpoint({ x: 1, y: 0.3 })).toBe(false);
  });

  it("keeps arrows bound at both ends to two different units; lowest binding id wins per end", () => {
    const owner = new Map([["A", "u1"], ["B", "u2"], ["C", "u1"], ["D", "u3"]]);
    const arrowsKnown = new Set(["a1", "a2", "a3", "a4"]);
    const bs = [
      bind("b:9", "a1", "end", "D"),
      bind("b:1", "a1", "start", "A"),
      bind("b:2", "a1", "end", "B"), // lower id than b:9: wins
      bind("b:3", "a2", "start", "A"),
      bind("b:4", "a2", "end", "C"), // same unit: dropped
      bind("b:5", "a3", "start", "A"), // loose end: dropped
      bind("b:6", "ghost", "start", "A"),
      bind("b:7", "ghost", "end", "B"), // unknown arrow: dropped
      bind("b:8", "a4", "start", "A"),
      bind("b:10", "a4", "end", "X"), // not in the layout: dropped
    ];
    const r = layoutArrows(bs, (id) => owner.get(id), (id) => (arrowsKnown.has(id) ? { id } : undefined));
    expect(r.edges).toEqual([{ from: "u1", to: "u2" }]);
    expect(r.arrows).toHaveLength(1);
    expect(r.arrows[0]).toMatchObject({ arrow: { id: "a1" }, from: "u1", to: "u2", start: { id: "b:1" }, end: { id: "b:2" } });
  });
});

describe("layoutArrowPlan", () => {
  const link = (start: LayoutBinding, end: LayoutBinding) => ({ from: "u1", to: "u2", start, end });

  it("moves precise side-midpoint ends of forward arrows to the flow sides", () => {
    const ranks = new Map([["u1", 0], ["u2", 1]]);
    const start = bind("s", "a", "start", "A", SIDE_ANCHORS.bottom);
    const end = bind("e", "a", "end", "B", SIDE_ANCHORS.top);
    expect(layoutArrowPlan([link(start, end)], ranks, "right")).toEqual([
      { binding: start, anchor: SIDE_ANCHORS.right },
      { binding: end, anchor: SIDE_ANCHORS.left },
    ]);
    // Already on the flow sides: nothing to do.
    expect(layoutArrowPlan([link(start, end)], ranks, "down")).toEqual([]);
  });

  it("leaves back arrows, legacy ends and custom anchors alone", () => {
    const fwd = new Map([["u1", 0], ["u2", 1]]);
    const back = new Map([["u1", 1], ["u2", 0]]);
    const s = bind("s", "a", "start", "A", SIDE_ANCHORS.top), e = bind("e", "a", "end", "B", SIDE_ANCHORS.top);
    expect(layoutArrowPlan([link(s, e)], back, "right")).toEqual([]);
    const legacy = bind("s2", "a", "start", "A", SIDE_ANCHORS.top, false);
    const custom = bind("e2", "a", "end", "B", { x: 0.2, y: 0 });
    expect(layoutArrowPlan([link(legacy, custom)], fwd, "right")).toEqual([]);
  });
});
