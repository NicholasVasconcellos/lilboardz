import { describe, expect, it } from "vitest";
import { listCategories } from "@open-board/shapes";
import { COMMON_SECTION, shapePickerSections } from "./shapePickerSections";

const COMMON = [
  { id: "text", label: "Text" },
  { id: "sticky", label: "Sticky note" },
  { id: "rectangle", label: "Rectangle" },
  { id: "diamond", label: "Diamond" },
];

describe("shapePickerSections", () => {
  it("puts common shapes first, then one labeled section per category", () => {
    const s = shapePickerSections(COMMON);
    expect(s[0]).toMatchObject({ id: COMMON_SECTION, label: "Common", items: COMMON });
    const cats = listCategories().map((c) => c.id);
    expect(s.slice(1).map((x) => x.id)).toEqual(cats.filter((id) => s.some((x) => x.id === id)));
    expect(s.length).toBeGreaterThan(2);
  });
  it("lists every registered shape exactly once", () => {
    const ids = shapePickerSections(COMMON).flatMap((x) => x.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of listCategories()) for (const id of c.shapes) expect(ids).toContain(id);
  });
  it("filters by name, case-insensitive, and drops empty sections", () => {
    const s = shapePickerSections(COMMON, "DIAM");
    expect(s.every((x) => x.items.length > 0)).toBe(true);
    expect(s.flatMap((x) => x.items.map((i) => i.id))).toContain("diamond");
    expect(s.find((x) => x.id === COMMON_SECTION)?.items.map((i) => i.id)).toEqual(["diamond"]);
  });
  it("matches keywords and non-registered kinds like sticky notes", () => {
    expect(shapePickerSections(COMMON, "sticky").flatMap((x) => x.items.map((i) => i.id))).toContain("sticky");
    expect(shapePickerSections(COMMON, "decision").flatMap((x) => x.items.map((i) => i.id))).toContain("diamond");
  });
  it("returns nothing for a query with no match", () => {
    expect(shapePickerSections(COMMON, "zzzz-no-shape")).toEqual([]);
  });
});
