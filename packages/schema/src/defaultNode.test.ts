import { describe, expect, it } from "vitest";
import { defaultNodeOf, getTheme, resolveNodeDefaults, themeNodeLayer } from "./index";

describe("default node", () => {
  it("base is no node type and rectangle", () => {
    expect(resolveNodeDefaults()).toEqual({ node: null, geo: "rectangle" });
  });

  it("theme layer: amorphous → sticky; 3d → geo + rounded; classic → nothing", () => {
    expect(resolveNodeDefaults(themeNodeLayer(getTheme("amorphous")))).toEqual({ node: "sticky", geo: "rectangle" });
    expect(resolveNodeDefaults(themeNodeLayer(getTheme("3d")))).toEqual({ node: "geo", geo: "rounded" });
    expect(resolveNodeDefaults(themeNodeLayer(getTheme("classic")))).toEqual({ node: null, geo: "rectangle" });
  });

  it("later layers win per key", () => {
    const theme = themeNodeLayer(getTheme("3d"));
    expect(resolveNodeDefaults(theme, { geo: "diamond" })).toEqual({ node: "geo", geo: "diamond" });
    expect(resolveNodeDefaults(theme, { geo: "diamond" }, { geo: "ellipse" })).toEqual({ node: "geo", geo: "ellipse" });
    expect(resolveNodeDefaults(theme, { geo: "diamond" }, { geo: "ellipse" }, { geo: "star", node: "sticky" })).toEqual({ node: "sticky", geo: "star" });
  });

  it("null/undefined/bad values fall through", () => {
    const theme = themeNodeLayer(getTheme("3d"));
    expect(resolveNodeDefaults(theme, null, undefined, { geo: "" }, { geo: 5 as never }, { node: "frame" as never }, { geo: "x".repeat(81) }, { node: null, geo: null })).toEqual({ node: "geo", geo: "rounded" });
  });

  it("defaultNodeOf uses the fallback type when no layer sets one", () => {
    expect(defaultNodeOf(resolveNodeDefaults(), "sticky")).toEqual({ type: "sticky" });
    expect(defaultNodeOf(resolveNodeDefaults(), "geo")).toEqual({ type: "geo", geo: "rectangle" });
    expect(defaultNodeOf(resolveNodeDefaults({ node: "geo", geo: "ellipse" }), "sticky")).toEqual({ type: "geo", geo: "ellipse" });
  });

  it("defaultNodeOf falls back to rectangle for unknown kinds", () => {
    expect(defaultNodeOf(resolveNodeDefaults({ node: "geo", geo: "nope" }), "sticky", () => false)).toEqual({ type: "geo", geo: "rectangle" });
  });
});
