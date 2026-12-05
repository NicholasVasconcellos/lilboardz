import { describe, expect, it } from "vitest";
import type { ShapeRecord } from "@open-board/schema";
import { naturalAspect, resetAspectBox } from "./index";

const base = { id: "shape:aaaaaa01", parentId: "page:main", index: "a0", x: 10, y: 20, rotation: 0, opacity: 1, isLocked: false, meta: {} };
const geo = (geo: string, w: number, h: number) => ({ ...base, type: "geo", props: { geo, w, h } }) as unknown as ShapeRecord;

describe("aspect ratio reset", () => {
  it("uses the shape's click-placed size as its natural ratio", () => {
    expect(naturalAspect(geo("ellipse", 300, 100))).toBe(1);
    expect(naturalAspect(geo("rectangle", 50, 50))).toBeCloseTo(180 / 110);
    expect(naturalAspect({ ...base, type: "icon", props: { w: 10, h: 10, svg: '<svg viewBox="0 0 48 24"></svg>' } } as unknown as ShapeRecord)).toBe(2);
    expect(naturalAspect({ ...base, type: "text", props: { w: 10 } } as unknown as ShapeRecord)).toBeNull();
  });

  it("keeps the center and the longer side", () => {
    expect(resetAspectBox(geo("ellipse", 300, 100))).toEqual({ x: 10, y: -80, w: 300, h: 300 });
    expect(resetAspectBox(geo("cylinder", 400, 100))).toEqual({ x: 47.5, y: -130, w: 325, h: 400 });
    expect(resetAspectBox(geo("ellipse", 120, 120))).toBeNull();
  });
});
