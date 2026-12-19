import { describe, expect, it } from "vitest";
import { bind, coerce } from "./bind";
import { scan } from "./scan";
import type { CommandSpec } from "./types";

const spec: CommandSpec = {
  name: "lanes", aliases: [], summary: "", noun: "lanes",
  params: [
    { name: "orientation", type: { kind: "enum", values: ["horizontal", "vertical"], aliases: { v: "vertical", h: "horizontal" } }, doc: "", positional: true, default: "horizontal" },
    { name: "lanes", type: { kind: "int", min: 1, max: 20 }, doc: "", positional: true },
    { name: "names", type: { kind: "text", maxLen: 200 }, doc: "", positional: true, rest: true, default: [] },
    { name: "title", type: { kind: "text", maxLen: 200 }, doc: "", positional: false, default: "Swimlanes" },
  ],
  build: () => ({ shapes: [], links: [], bounds: { w: 1, h: 1 }, select: [] }),
};
const b = (line: string) => bind(spec, scan(`#lanes ${line}`).args);

describe("bind", () => {
  it("positional args fill params in order", () => {
    const r = b("vertical, 2, A, B");
    expect(r.values).toMatchObject({ orientation: "vertical", lanes: 2, names: ["A", "B"] });
    expect(r.errors).toEqual([]);
  });

  it("token that fails enum and int falls through to rest text", () => {
    const r = b("Design, Build, Ship");
    expect(r.values).toMatchObject({ orientation: "horizontal", names: ["Design", "Build", "Ship"] });
    expect(r.values.lanes).toBeUndefined();
    expect(r.tokenParam).toEqual(["names", "names", "names"]);
  });

  it("number lands on the int param when orientation is omitted", () => {
    const r = b("3, A, B");
    expect(r.values).toMatchObject({ orientation: "horizontal", lanes: 3, names: ["A", "B"] });
  });

  it("quoted number stays text", () => {
    const r = b('"3", "vertical"');
    expect(r.values).toMatchObject({ orientation: "horizontal", names: ["3", "vertical"] });
    expect(r.values.lanes).toBeUndefined();
  });

  it("empty token skips one param", () => {
    const r = b(", 4, A");
    expect(r.values).toMatchObject({ orientation: "horizontal", lanes: 4, names: ["A"] });
  });

  it("named arg fills its param; unknown key stays positional text", () => {
    const r = b("title=Roadmap, a=b");
    expect(r.values.title).toBe("Roadmap");
    expect(r.values.names).toEqual(["a=b"]);
    expect(r.errors).toEqual([]);
  });

  it("same param given twice is an error", () => {
    const r = b("vertical, orientation=horizontal");
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.param).toBe("orientation");
  });

  it("enum aliases resolve (v → vertical)", () => {
    expect(b("v").values.orientation).toBe("vertical");
    expect(b("H").values.orientation).toBe("horizontal");
  });

  it("int out of range names the param and the range", () => {
    const r = b("lanes=25");
    expect(r.errors[0]!.message).toBe("lanes: expected a number from 1 to 20, got '25'");
    const r2 = b("vertical, 25");
    expect(r2.errors[0]!.param).toBe("lanes");
  });

  it("color accepts palette names and #rrggbb, rejects others", () => {
    const t = { kind: "color" } as const;
    expect(coerce(t, { value: "Blue", quoted: false })).toEqual({ ok: true, value: "blue" });
    expect(coerce(t, { value: "#A0b0C0", quoted: false })).toEqual({ ok: true, value: "#a0b0c0" });
    expect(coerce(t, { value: "teal", quoted: false }).ok).toBe(false);
    expect(coerce(t, { value: "#abc", quoted: false }).ok).toBe(false);
  });

  it("a failed token occupies the first param it tried, so later tokens still bind", () => {
    const g: CommandSpec = {
      ...spec,
      params: [
        { name: "cols", type: { kind: "int", min: 1, max: 20 }, doc: "", positional: true },
        { name: "rows", type: { kind: "int", min: 1, max: 20 }, doc: "", positional: true },
      ],
    };
    const r = bind(g, scan("#g 3, foo").args);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.message).toBe("rows: expected a number from 1 to 20, got 'foo'");
    const r2 = bind(g, scan("#g foo, 4").args);
    // Before: "foo" used up both params and "4" was reported as too many arguments.
    expect(r2.errors.map((e) => e.param)).toEqual(["cols"]);
    expect(r2.values.rows).toBe(4);
  });

  it("reports only the first failed token; later tokens still bind", () => {
    const g: CommandSpec = {
      ...spec,
      params: [
        { name: "rows", type: { kind: "int", min: 1, max: 20 }, doc: "", positional: true },
        { name: "cols", type: { kind: "int", min: 1, max: 20 }, doc: "", positional: true },
        { name: "kind", type: { kind: "enum", values: ["sticky", "rect"] }, doc: "", positional: true },
      ],
    };
    // "4" would also fail kind; only the first failure is shown.
    const r = bind(g, scan("#g 3, foo, 4").args);
    expect(r.errors.map((e) => e.param)).toEqual(["cols"]);
    expect(r.values.rows).toBe(3);
    expect(r.next).toBeNull();
    expect(bind(g, scan("#g 3, 4, rect").args).errors).toEqual([]);
  });

  it("a token the rest param can't take names the first param tried", () => {
    const c: CommandSpec = {
      ...spec,
      params: [
        { name: "size", type: { kind: "int", min: 1, max: 20 }, doc: "", positional: true },
        { name: "colors", type: { kind: "color" }, doc: "", positional: true, rest: true, default: [] },
      ],
    };
    const r = bind(c, scan("#c teal").args);
    expect(r.errors.map((e) => e.param)).toEqual(["size"]);
  });

  it("reports the next unfilled positional param", () => {
    expect(b("").next).toBe("orientation");
    expect(b("vertical").next).toBe("lanes");
    expect(b("Design").next).toBe("names");
  });
});
