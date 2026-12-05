import { describe, expect, it } from "vitest";
import { addToOrder, indexFromY, move, removeFromOrder } from "./reorder";

describe("reorder helpers", () => {
  it("addToOrder appends once; removeFromOrder", () => {
    expect(addToOrder(["a"], "b")).toEqual(["a", "b"]);
    expect(addToOrder(["a", "b"], "a")).toEqual(["a", "b"]);
    expect(removeFromOrder(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
  it("move: up, down, clamped, no-op", () => {
    expect(move(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(move(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(move(["a", "b", "c"], 0, 9)).toEqual(["b", "c", "a"]);
    expect(move(["a", "b", "c"], 1, 1)).toEqual(["a", "b", "c"]);
    expect(move(["a", "b", "c"], 5, 0)).toEqual(["a", "b", "c"]);
  });
  it("indexFromY against the other rows' midpoints", () => {
    expect(indexFromY(0, [25, 75])).toBe(0);
    expect(indexFromY(50, [25, 75])).toBe(1);
    expect(indexFromY(100, [25, 75])).toBe(2);
    expect(indexFromY(10, [])).toBe(0);
  });
});
