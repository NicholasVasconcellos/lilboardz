import { describe, expect, it } from "vitest";
import { clampToView } from "./ContextBar";

describe("clampToView", () => {
  it("keeps a dropped bar where it is when it fits", () => {
    expect(clampToView(100, 200, 300, 44, 1000, 800)).toEqual({ x: 100, y: 200 });
  });
  it("pulls a bar dragged off-screen back inside an 8px margin", () => {
    expect(clampToView(-50, -20, 300, 44, 1000, 800)).toEqual({ x: 8, y: 8 });
    expect(clampToView(900, 790, 300, 44, 1000, 800)).toEqual({ x: 692, y: 748 });
  });
});
