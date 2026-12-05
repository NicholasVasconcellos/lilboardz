import { describe, expect, it } from "vitest";
import { isValidElement } from "react";
import { BOARD_ICONS } from "@open-board/schema";
import { BOARD_ICON_DEFS, boardIconLabel } from "./boardIcons";

describe("board icon art", () => {
  it("has a unique label and a path for every icon id", () => {
    expect(Object.keys(BOARD_ICON_DEFS).sort()).toEqual([...BOARD_ICONS].sort());
    const labels = BOARD_ICONS.map(boardIconLabel);
    for (const [i, l] of labels.entries()) expect(l.trim(), BOARD_ICONS[i]).not.toBe("");
    expect(new Set(labels).size).toBe(BOARD_ICONS.length);
    for (const id of BOARD_ICONS) expect(isValidElement(BOARD_ICON_DEFS[id].path), id).toBe(true);
  });
});
