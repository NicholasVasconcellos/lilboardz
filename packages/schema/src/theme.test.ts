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
    const geo = { type: "geo", props: { color: "red", fill: "white", dash: "solid", textColor: "green" } };
    expect(themePatch(geo, theme as never)).toEqual({ fill: "semi", dash: "dashed", font: "serif" });
    expect(themePatch(geo, theme as never, { colors: true })).toEqual({ color: "blue", fill: "semi", dash: "dashed", font: "serif", textColor: undefined });
    expect(themePatch({ type: "frame", props: { name: "x" } }, theme as never)).toBeNull();
    expect(themePatch({ type: "draw", props: { color: "black" } }, getTheme("classic"))).toBeNull();
  });
});
