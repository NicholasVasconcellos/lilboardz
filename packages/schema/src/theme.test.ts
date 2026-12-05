import { describe, expect, it } from "vitest";
import { BoardThemeSchema, COLORS, DEFAULT_THEME_ID, getTheme, isThemeId, THEMES, themePatch } from "./index";

describe("themes", () => {
  it("every theme matches the token schema", () => {
    for (const t of THEMES) {
      const r = BoardThemeSchema.safeParse(t);
      expect(r.success, `${t.id}: ${r.success ? "" : r.error.message}`).toBe(true);
    }
  });

  it("ids are unique and defaults use real colors", () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const t of THEMES) {
      for (const d of Object.values(t.defaults)) expect(COLORS).toContain(d.color);
      if (t.defaults.geo.fillColor) expect(COLORS).toContain(t.defaults.geo.fillColor);
    }
  });

  it("unknown ids fall back to the default theme", () => {
    expect(getTheme("nope").id).toBe(DEFAULT_THEME_ID);
    expect(getTheme(undefined).id).toBe(DEFAULT_THEME_ID);
    expect(isThemeId("dark")).toBe(true);
    expect(isThemeId("<script>")).toBe(false);
  });

  it("themePatch keeps colors unless asked", () => {
    const theme = { ...getTheme("classic"), defaults: { ...getTheme("classic").defaults, geo: { color: "blue", fill: "semi", dash: "dashed", font: "serif" } } } as const;
    const geo = { type: "geo", props: { color: "red", fill: "white", dash: "solid", textColor: "green", font: "mono", fontSize: 30 } };
    expect(themePatch(geo, theme as never)).toEqual({ fill: "semi", dash: "dashed", font: undefined });
    expect(themePatch(geo, theme as never, { colors: true })).toEqual({ color: "blue", fill: "semi", dash: "dashed", font: undefined, textColor: undefined });
    expect(themePatch(geo, theme as never, { sizes: true })).toEqual({ fill: "semi", dash: "dashed", font: undefined, fontSize: undefined });
    expect(themePatch({ type: "frame", props: { name: "x" } }, theme as never)).toBeNull();
    expect(themePatch({ type: "draw", props: { color: "black" } }, getTheme("classic"))).toBeNull();
  });

  it("each theme has its own matched typography", () => {
    for (const t of THEMES) {
      for (const k of ["sticky", "geo", "text"] as const) expect(t.defaults[k].font ?? "sans").toBe(t.typography[k].font);
    }
    const looks = new Set(THEMES.map((t) => JSON.stringify([t.typography, t.fonts[t.typography.sticky.font]])));
    expect(looks.size).toBe(THEMES.length);
  });

  it("glass surfaces are see-through", () => {
    const glass = getTheme("glass");
    expect(BoardThemeSchema.shape.sticky.safeParse(glass.sticky).success).toBe(true);
    expect(glass.sticky.glass!.alpha).toBeLessThanOrEqual(0.5);
    expect(glass.geo.glass!.alpha).toBeLessThanOrEqual(0.5);
    expect(glass.frame.glass!.alpha).toBeLessThanOrEqual(0.3);
    expect(glass.sticky.glass!.blur).toBeGreaterThan(0);
    expect(BoardThemeSchema.shape.geo.safeParse({ glass: { alpha: 0.3, highlight: "#fff", sheen: 2 } }).success).toBe(false);
  });
});

describe("paper theme", () => {
  const paper = getTheme("paper");
  it("is listed and uses ruled paper, rough ink and hard shadows", () => {
    expect(paper.id).toBe("paper");
    expect(paper.canvas.background).toEqual({ kind: "solid", color: "#fbf9f1" });
    expect(paper.canvas.grid).toMatchObject({ kind: "ruled", size: 28, margin: { x: expect.any(Number) } });
    expect(paper.rough).toEqual({ roughness: 0.45, bowing: 0.25 });
    expect(paper.geo.shadow).toMatchObject({ color: "#161616", blur: 0 });
    expect(paper.sticky.shadow).toMatchObject({ blur: 0 });
    expect(paper.frame.title).toMatchObject({ font: "hand", underline: true });
    expect(paper.fonts.sans).toContain("Patrick Hand");
    expect(paper.fonts.hand).toContain("Caveat");
    expect(paper.defaults.arrow.kind).toBe("curved");
    expect(paper.defaults.geo.fill).toBe("solid");
  });

  it("schema rejects bad rough, grid and dash tokens", () => {
    expect(BoardThemeSchema.safeParse({ ...paper, rough: { roughness: 9, bowing: 0 } }).success).toBe(false);
    expect(BoardThemeSchema.safeParse({ ...paper, canvas: { ...paper.canvas, grid: { kind: "bogus", color: "#000" } } }).success).toBe(false);
    expect(BoardThemeSchema.safeParse({ ...paper, defaults: { ...paper.defaults, arrow: { ...paper.defaults.arrow, dash: "wavy" } } }).success).toBe(false);
    expect(BoardThemeSchema.safeParse({ ...paper, defaults: { ...paper.defaults, arrow: { ...paper.defaults.arrow, dash: "dashdot" } } }).success).toBe(true);
  });
});
