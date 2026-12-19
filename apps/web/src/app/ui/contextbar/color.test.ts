import { describe, expect, it } from "vitest";
import { hexToHsv, hsToWheel, hsvToHex, loadRecent, MAX_RECENT, normalizeHex, pushRecent, saveRecent, wheelToHs } from "./color";
import { customSwatch, swatch, PALETTE } from "../../engine/theme";

describe("color math", () => {
  it("normalizes loose hex and rgb input", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("12ab3F")).toBe("#12ab3f");
    expect(normalizeHex(" rgb(255, 0, 16) ")).toBe("#ff0010");
    for (const bad of ["", "#12", "#gggggg", "rgb(300,0,0)", "red"]) expect(normalizeHex(bad)).toBeNull();
  });

  it("round-trips hex through HSV", () => {
    for (const hex of ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#7a4fd6", "#d9a400", "#123456"]) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv("#00ffff").h).toBeCloseTo(180);
  });

  it("maps the wheel: red up, clockwise, saturation out to the rim", () => {
    expect(wheelToHs(0, -50, 50)).toEqual({ h: 0, s: 1 });
    expect(wheelToHs(50, 0, 50).h).toBeCloseTo(90);
    expect(wheelToHs(0, 25, 50)).toEqual({ h: 180, s: 0.5 });
    expect(wheelToHs(-200, 0, 50)).toEqual({ h: 270, s: 1 });
    const p = hsToWheel(120, 0.5, 80);
    const back = wheelToHs(p.x, p.y, 80);
    expect(back.h).toBeCloseTo(120);
    expect(back.s).toBeCloseTo(0.5);
  });

  it("keeps recents unique, newest first, capped", () => {
    let list: string[] = [];
    for (let i = 0; i < MAX_RECENT + 3; i++) list = pushRecent(list, `#0000${i.toString(16).padStart(2, "0")}`);
    expect(list).toHaveLength(MAX_RECENT);
    list = pushRecent(list, "#0000" + (MAX_RECENT + 1).toString(16).padStart(2, "0"));
    expect(new Set(list).size).toBe(list.length);
    expect(pushRecent(["#111111"], "nope")).toEqual(["#111111"]);
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveRecent(["#aabbcc", "#ABCDEF"], storage);
    expect(loadRecent(storage)).toEqual(["#aabbcc", "#abcdef"]);
    mem.set("ob.recentColors", "{bad json");
    expect(loadRecent(storage)).toEqual([]);
  });
});

describe("custom color swatches", () => {
  it("uses the picked color for strokes and notes, a pale tint for light fill", () => {
    const s = customSwatch("#3366CC");
    expect(s.solid).toBe("#3366cc");
    expect(s.note).toBe("#3366cc");
    expect(s.semi).not.toBe("#3366cc");
    expect(customSwatch("#ffff80").noteText).toBe("#1d1f23");
    expect(customSwatch("#101040").noteText).toBe("#f5f5f5");
  });

  it("resolves names, hex and junk through the palette", () => {
    expect(swatch("red")).toBe(PALETTE.red);
    expect(swatch("#3366cc").solid).toBe("#3366cc");
    expect(swatch("nope")).toBe(PALETTE.black);
    expect(swatch(undefined)).toBe(PALETTE.black);
    expect("#3366cc" in PALETTE).toBe(true);
    expect("purple" in PALETTE).toBe(false);
  });
});
