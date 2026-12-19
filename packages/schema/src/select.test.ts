import { describe, expect, it } from "vitest";
import { invertIds, kindKey, sameKindIds } from "./select";

const geo = (id: string, g: string) => ({ id, type: "geo", props: { geo: g } });

describe("select helpers", () => {
  it("kindKey: geo uses props.geo, others use type", () => {
    expect(kindKey(geo("a", "rectangle"))).toBe("geo:rectangle");
    expect(kindKey({ type: "sticky", props: {} })).toBe("sticky");
    expect(kindKey({ type: "geo" })).toBe("geo");
  });
  it("sameKindIds: rectangles do not match ellipses", () => {
    const shapes = [geo("a", "rectangle"), geo("b", "ellipse"), geo("c", "rectangle")];
    expect(sameKindIds(shapes, ["a"])).toEqual(["a", "c"]);
  });
  it("sameKindIds: several seed kinds give the union", () => {
    const shapes = [geo("a", "rectangle"), geo("b", "ellipse"), { id: "s", type: "sticky" }, { id: "t", type: "text" }];
    expect(sameKindIds(shapes, ["a", "s"])).toEqual(["a", "s"]);
    expect(sameKindIds(shapes, ["missing"])).toEqual([]);
  });
  it("invertIds: keeps input order, empty selection returns all", () => {
    expect(invertIds(["a", "b", "c"], ["b"])).toEqual(["a", "c"]);
    expect(invertIds(["a", "b"], [])).toEqual(["a", "b"]);
  });
});
