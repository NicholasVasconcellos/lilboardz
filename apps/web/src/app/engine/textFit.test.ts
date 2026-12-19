import { afterEach, describe, expect, it } from "vitest";
import { classic, getTheme, type ShapeOf } from "@open-board/schema";
import { autoFitText, layoutText } from "./text";
import { textStyleOf, PLAIN } from "./textStyle";
import { geoLayout, stickyLayout } from "./render";
import { autoFitMax, setActiveTheme, STICKY_MIN_FONT } from "./theme";

const base = { typeName: "shape", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {} } as const;
const sticky = (props: Partial<ShapeOf<"sticky">["props"]> = {}) =>
  ({ ...base, id: "shape:sticky1", type: "sticky", props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "", ...props } }) as ShapeOf<"sticky">;
const geo = (props: Partial<ShapeOf<"geo">["props"]> = {}) =>
  ({ ...base, id: "shape:geo111", type: "geo", props: { w: 240, h: 160, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "", ...props } }) as ShapeOf<"geo">;

afterEach(() => setActiveTheme(classic));

describe("autoFitText", () => {
  it("grows short text up to max and shrinks long text to fit", () => {
    expect(autoFitText("Hi", 200, 200, 10, 60).fontSize).toBe(60);
    const long = "lots of words ".repeat(30);
    const l = autoFitText(long, 200, 200, 10, 60);
    expect(l.fontSize).toBeLessThan(60);
    expect(l.fontSize).toBeGreaterThanOrEqual(10);
    expect(l.height).toBeLessThanOrEqual(200);
    // Half a pixel bigger would not fit.
    expect(layoutText(long, l.fontSize + 0.5, 200).height > 200 || l.fontSize === 60).toBe(true);
  });

  it("never breaks a word to grow, and wraps at min when nothing fits", () => {
    const l = autoFitText("Supercalifragilistic", 100, 400, 6, 80);
    expect((20 * 55 * l.fontSize) / 100).toBeLessThanOrEqual(100);
    const tiny = autoFitText("word ".repeat(500), 50, 20, 8, 40);
    expect(tiny.fontSize).toBe(8);
  });

  it("matches a brute-force half-pixel search", () => {
    for (const [t, w, h] of [["aaaa aaaa", 110, 130], ["one two three four five", 160, 160], ["x", 50, 300], ["hello world ".repeat(12), 220, 140]] as const) {
      let brute = 10;
      for (let s = 10; s <= 200; s += 0.5) {
        const word = Math.max(...t.split(/\s+/).filter(Boolean).map((x) => x.length * 55 * s / 100));
        if (word <= w && layoutText(t, s, w).height <= h) brute = s;
      }
      expect(autoFitText(t, w, h, 10, 200).fontSize).toBe(brute);
    }
  });

  it("sizes empty text like a short word", () => {
    expect(autoFitText("", 200, 200, 10, 50).fontSize).toBe(autoFitText("Ag", 200, 200, 10, 50).fontSize);
  });
});

describe("auto-fit shapes", () => {
  it("stickies without fontSize fill the note; with fontSize they only shrink", () => {
    const auto = stickyLayout(sticky({ text: "Idea" }));
    expect(auto.fontSize).toBe(autoFitMax("m", 168));
    expect(auto.fontSize).toBeGreaterThan(24);
    expect(stickyLayout(sticky({ text: "Idea", fontSize: 20 })).fontSize).toBe(20);
    expect(stickyLayout(sticky({ text: "word ".repeat(200), fontSize: 30 })).fontSize).toBe(STICKY_MIN_FONT);
  });

  it("the size preset scales how big auto text grows", () => {
    expect(stickyLayout(sticky({ text: "Hi", size: "s" })).fontSize).toBeLessThan(stickyLayout(sticky({ text: "Hi", size: "xl" })).fontSize);
  });

  it("geo text auto-fits its box; own fontSize is fixed", () => {
    expect(geoLayout(geo({ text: "Go" })).fontSize).toBeGreaterThan(22);
    expect(geoLayout(geo({ text: "word ".repeat(80) })).fontSize).toBeLessThan(22);
    expect(geoLayout(geo({ text: "Go", fontSize: 18 })).fontSize).toBe(18);
  });
});

describe("theme typography", () => {
  it("records without a font follow the theme; an own font overrides", () => {
    const amorphous = getTheme("amorphous");
    setActiveTheme(amorphous);
    expect(textStyleOf({}, "sticky").family).toBe(amorphous.fonts.hand);
    expect(textStyleOf({}, "geo").family).toBe(amorphous.fonts.serif);
    expect(textStyleOf({ font: "sans" }, "sticky").family).toBe(amorphous.fonts.sans);
    setActiveTheme(classic);
    expect(textStyleOf({}, "sticky").family).toBe(classic.fonts.sans);
  });

  it("weight, tracking and line height come from the theme", () => {
    const t3 = getTheme("3d");
    setActiveTheme(t3);
    const st = textStyleOf({}, "sticky");
    expect(st.weight).toBe(t3.typography.sticky.weight);
    expect(textStyleOf({ bold: true }, "sticky").weight).toBe(t3.typography.sticky.boldWeight);
    expect(layoutText("a", 20, Infinity, st).lineHeight).toBeCloseTo(20 * t3.typography.sticky.lineHeight);
    expect(PLAIN.weight).toBe(t3.typography.label.weight);
    expect(st.key).not.toBe(textStyleOf({ bold: true }, "sticky").key);
  });

  it("switching theme re-fits text (new metrics)", () => {
    const s = sticky({ text: "A longer sticky note that needs to wrap over a few lines" });
    const before = stickyLayout(s);
    setActiveTheme(getTheme("3d"));
    const after = stickyLayout(s);
    expect(after.lineHeight / after.fontSize).toBeCloseTo(getTheme("3d").typography.sticky.lineHeight);
    expect(before.lineHeight / before.fontSize).toBeCloseTo(classic.typography.sticky.lineHeight);
  });
});
