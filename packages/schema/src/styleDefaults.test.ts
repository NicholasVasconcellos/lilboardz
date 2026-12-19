import { describe, expect, it } from "vitest";
import {
  BUILTIN_STYLE_DEFAULTS, applyStyleDefaults, defaultGeoSize, getTheme, mergeStyleDefaults,
  parseStyleDefaults, patchStyleDefaults, resolveStyleDefaults, themeStyleDefaults,
} from "./index";

describe("parseStyleDefaults", () => {
  it("keeps custom hex colors and drops bad ones", () => {
    expect(parseStyleDefaults({ sticky: { color: "#12abEF" }, geo: { fillColor: "#xyz" } })).toEqual({ sticky: { color: "#12abEF" } });
  });
  it("reads garbage as empty", () => {
    for (const v of [null, undefined, "x", 5, [], { sticky: 5 }, { sticky: [] }]) expect(parseStyleDefaults(v)).toEqual({});
  });

  it("drops bad fields one by one and keeps valid siblings", () => {
    const v = {
      sticky: { color: "pink", size: "huge", w: 5, h: 300, extra: 1 },
      geo: { geo: "<b>", fill: "solid", strokeWidth: 99, fontSize: 3 },
      arrow: { kind: "curved", arrowheadEnd: "dot" },
      nope: { color: "red" },
      draw: { color: "nope" },
    };
    expect(parseStyleDefaults(v)).toEqual({
      sticky: { color: "pink", h: 300 },
      geo: { fill: "solid" },
      arrow: { kind: "curved", arrowheadEnd: "dot" },
    });
  });

  it("ignores prototype keys", () => {
    const v = JSON.parse('{"__proto__":{"color":"red"},"text":{"__proto__":{"x":1},"align":"end"}}');
    const out = parseStyleDefaults(v);
    expect(out).toEqual({ text: { align: "end" } });
    expect(({} as Record<string, unknown>).color).toBeUndefined();
  });

  it("keeps pack geo ids", () => {
    expect(parseStyleDefaults({ geo: { geo: "flow/terminator" } })).toEqual({ geo: { geo: "flow/terminator" } });
  });
});

describe("mergeStyleDefaults", () => {
  it("later layers win per key and inputs are not mutated", () => {
    const a = { sticky: { color: "yellow" as const, w: 100 } };
    const b = { sticky: { color: "pink" as const }, arrow: { kind: "elbow" as const } };
    const out = mergeStyleDefaults(a, null, b, undefined);
    expect(out).toEqual({ sticky: { color: "pink", w: 100 }, arrow: { kind: "elbow" } });
    expect(a.sticky.color).toBe("yellow");
    out.sticky!.w = 5;
    expect(a.sticky.w).toBe(100);
  });
});

describe("patchStyleDefaults", () => {
  const cur = { sticky: { color: "pink" as const, w: 300 }, arrow: { kind: "elbow" as const } };
  it("sets and clears", () => {
    expect(patchStyleDefaults(cur, { sticky: { color: "blue" } })).toEqual({ sticky: { color: "blue", w: 300 }, arrow: { kind: "elbow" } });
    expect(patchStyleDefaults(cur, { sticky: { w: null } })).toEqual({ sticky: { color: "pink" }, arrow: { kind: "elbow" } });
    expect(patchStyleDefaults(cur, { arrow: null })).toEqual({ sticky: { color: "pink", w: 300 } });
    expect(patchStyleDefaults(cur, { arrow: { kind: null } })).toEqual({ sticky: { color: "pink", w: 300 } });
    expect(patchStyleDefaults(cur, null)).toEqual({});
  });
  it("rejects unknown keys and bad values", () => {
    expect(() => patchStyleDefaults(cur, { sticky: { nope: 1 } })).toThrow();
    expect(() => patchStyleDefaults(cur, { frame: {} })).toThrow();
    expect(() => patchStyleDefaults(cur, { arrow: { kind: "zigzag" } })).toThrow();
    expect(() => patchStyleDefaults(cur, "x")).toThrow();
  });
});

describe("resolveStyleDefaults", () => {
  it("classic equals the built-in defaults", () => {
    expect(resolveStyleDefaults(getTheme("classic"))).toEqual(BUILTIN_STYLE_DEFAULTS);
  });
  it("layers theme < board < user and drops theme fonts", () => {
    const glass = getTheme("glass");
    const r = resolveStyleDefaults(glass);
    expect(r.geo.fill).toBe("semi");
    expect(r.geo.strokeWidth).toBe(2);
    expect(r.geo.font).toBeUndefined();
    expect(themeStyleDefaults(glass).sticky).toEqual({ color: "light-blue" });
    const b = resolveStyleDefaults(glass, { geo: { fill: "solid" }, arrow: { kind: "elbow" } }, { arrow: { kind: "straight" } });
    expect(b.geo.fill).toBe("solid");
    expect(b.arrow.kind).toBe("straight");
    expect(b.arrow.color).toBe("grey");
  });
  it("keeps a geo size with its layer's kind", () => {
    const classic = getTheme("classic");
    const r = resolveStyleDefaults(classic, { geo: { geo: "ellipse", w: 300, h: 200 } }, { geo: { geo: "triangle" } });
    expect(r.geo.geo).toBe("triangle");
    expect(r.geo.w).toBeUndefined();
    expect(r.geo.h).toBeUndefined();
    const same = resolveStyleDefaults(classic, { geo: { geo: "ellipse", w: 300, h: 200 } }, { geo: { geo: "ellipse", color: "red" } });
    expect(same.geo).toMatchObject({ geo: "ellipse", w: 300, h: 200, color: "red" });
    const own = resolveStyleDefaults(classic, { geo: { geo: "ellipse", w: 300, h: 200 } }, { geo: { geo: "triangle", w: 90, h: 80 } });
    expect(own.geo).toMatchObject({ geo: "triangle", w: 90, h: 80 });
    expect(resolveStyleDefaults(classic, { geo: { w: 300, h: 200 } }, { geo: { geo: "triangle" } }).geo.w).toBeUndefined();
  });
});

describe("applyStyleDefaults", () => {
  const d = { geo: { color: "blue" as const, fillColor: "pink" as const, w: 300, h: 50 }, sticky: { color: "green" as const } };
  it("fills only missing keys", () => {
    expect(applyStyleDefaults("sticky", { color: "red", text: "a" }, d)).toEqual({ color: "red", text: "a" });
    expect(applyStyleDefaults("sticky", {}, d)).toEqual({ color: "green" });
  });
  it("skips fillColor when color is given", () => {
    expect(applyStyleDefaults("geo", { color: "red" }, d)).toEqual({ color: "red", w: 300, h: 50 });
  });
  it("geo w/h only for the default kind and only when no size is given", () => {
    expect(applyStyleDefaults("geo", { geo: "ellipse" }, d)).toEqual({ geo: "ellipse", color: "blue", fillColor: "pink" });
    expect(applyStyleDefaults("geo", { w: 10 }, d)).toEqual({ w: 10, color: "blue", fillColor: "pink" });
  });
  it("leaves other types alone", () => {
    const p = { w: 1 };
    expect(applyStyleDefaults("frame", p, d)).toBe(p);
    expect(applyStyleDefaults("emoji", p, d)).toBe(p);
  });
});

describe("defaultGeoSize", () => {
  it("needs both w and h and the default kind", () => {
    expect(defaultGeoSize({}, "rectangle")).toBeNull();
    expect(defaultGeoSize({ geo: { w: 100 } }, "rectangle")).toBeNull();
    expect(defaultGeoSize({ geo: { w: 100, h: 80 } }, "rectangle")).toEqual([100, 80]);
    expect(defaultGeoSize({ geo: { w: 100, h: 80 } }, "ellipse")).toBeNull();
    expect(defaultGeoSize({ geo: { geo: "ellipse", w: 100, h: 80 } }, "ellipse")).toEqual([100, 80]);
  });
});
