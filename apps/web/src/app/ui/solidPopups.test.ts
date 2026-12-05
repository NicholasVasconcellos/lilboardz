import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** Menus, popovers, panels and dialogs must be opaque in every theme (no board showing through). */
const here = dirname(fileURLToPath(import.meta.url));
const read = (f: string) => readFileSync(resolve(here, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const POPUPS = [".ob-menu", ".ob-pop", ".ob-cm", ".ob-picker", ".ob-dialog", ".ob-theme-panel", ".ob-panel", ".ob-sidebar", ".ob-shapes", ".ob-cmt-panel", ".ob-kb-panel", ".ob-cmt-card", ".ob-cmt-pop", ".ob-cmt-menu", ".ob-cb-pop", ".ob-cmd"];

function solidRule(css: string, prefix: string) {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1]!.trim().includes(`${prefix} .ob-root :is(`)) return { sel: m[1]!, body: m[2]! };
  }
  return undefined;
}

describe("solid popups", () => {
  it("app.css gives every popup an opaque base and no backdrop blur", () => {
    const r = solidRule(read("app.css"), "html");
    expect(r).toBeDefined();
    for (const c of POPUPS) expect(r!.sel, c).toContain(c);
    expect(r!.body).toMatch(/background-color:\s*var\(--ob-bg\)/);
    expect(r!.body).toMatch(/backdrop-filter:\s*none/);
  });

  for (const theme of ["amorphous", "3d"]) {
    it(`${theme} keeps its look on the same popups, over the opaque base`, () => {
      const r = solidRule(read(`themes/${theme}.css`), `html[data-theme="${theme}"]`);
      expect(r).toBeDefined();
      for (const c of POPUPS) expect(r!.sel, c).toContain(c);
      expect(r!.body).not.toMatch(/background(-color)?:/);
    });
  }
});
