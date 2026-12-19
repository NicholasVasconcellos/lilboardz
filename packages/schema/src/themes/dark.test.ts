import { describe, expect, it } from "vitest";
import { dark } from "./dark";

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const bg = dark.canvas.background.kind === "solid" ? dark.canvas.background.color : "";

describe("dark theme contrast (WCAG AA)", () => {
  it("chrome text is readable", () => {
    expect(contrast(dark.ui.ink, dark.ui.panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.ui.muted, dark.ui.panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.ui.accent, dark.ui.panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.ui.accent, dark.ui.accentSoft)).toBeGreaterThanOrEqual(4.5);
  });
  it("canvas text and frames are readable", () => {
    expect(contrast(dark.ink.text, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.ink.text, dark.frame.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.frame.label, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.canvasUi.selection, bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(dark.ink.outline!, bg)).toBeGreaterThanOrEqual(2.5);
  });
  for (const [name, s] of Object.entries(dark.palette)) {
    it(`${name}: note text, semi fill text, strokes`, () => {
      expect(contrast(s.noteText, s.note)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.ink.text, s.semi)).toBeGreaterThanOrEqual(4.5);
      // "white" is a dark surface on purpose; its stroke gets an outline in the renderer.
      if (name !== "white") expect(contrast(s.solid, bg)).toBeGreaterThanOrEqual(3);
      if (name !== "white") expect(contrast(s.solid, s.semi)).toBeGreaterThanOrEqual(3);
      // Text on a solid fill: the better of dark text / theme ink must pass.
      expect(Math.max(contrast("#1d1f23", s.solid), contrast(dark.ink.text, s.solid))).toBeGreaterThanOrEqual(4.5);
    });
  }
});
