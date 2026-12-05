import { describe, it, expect } from "vitest";
import { parseRecord, createShapeId, createBoardId } from "./index";

describe("schema", () => {
  it("accepts a valid sticky", () => {
    const r = parseRecord({
      id: createShapeId(), type: "sticky", parentId: "page:main", index: "a1",
      x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hi" },
    });
    expect(r).not.toBeNull();
  });
  it("rejects junk", () => {
    expect(parseRecord({ id: "shape:x", type: "sticky" })).toBeNull();
  });
  it("board ids are long", () => {
    expect(createBoardId()).toHaveLength(22);
  });
});

describe("randomId", () => {
  it("uses only the id alphabet and the requested length", () => {
    for (let i = 0; i < 200; i++) expect(createBoardId()).toMatch(/^[A-Za-z0-9]{22}$/);
  });
});

import { BOARD_ICONS, MAX_BOARD_NAME, parseBoardIcon, parseBoardName } from "./index";
describe("board meta", () => {
  it("accepts only listed icons", () => {
    expect(parseBoardIcon(BOARD_ICONS[0])).toBe(BOARD_ICONS[0]);
    expect(parseBoardIcon("<img>")).toBe("");
    expect(parseBoardIcon(42)).toBe("");
  });
  it("caps names", () => {
    expect(parseBoardName("x".repeat(MAX_BOARD_NAME + 5))).toHaveLength(MAX_BOARD_NAME);
    expect(parseBoardName(null)).toBe("");
  });
});
