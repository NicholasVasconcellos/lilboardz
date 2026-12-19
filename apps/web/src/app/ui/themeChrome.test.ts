import { describe, expect, it } from "vitest";
import { getTheme } from "@open-board/schema";
import { applyChrome } from "./themeChrome";

describe("applyChrome", () => {
  it("sets the theme's error and warn tokens", () => {
    const root = document.createElement("div");
    const dark = getTheme("dark");
    applyChrome(dark, root);
    expect(root.style.getPropertyValue("--ob-error")).toBe(dark.ui.error);
    expect(root.style.getPropertyValue("--ob-warn")).toBe(dark.ui.warn);
    applyChrome(getTheme("classic"), root);
    expect(root.style.getPropertyValue("--ob-error")).toBe(getTheme("classic").ui.error);
  });
});
