import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("points CSS uses theme tokens only", () => {
  it("join styles", () => {
    const css = strip(readFileSync(resolve(here, "points.css"), "utf8"));
    expect(css).toContain(".ob-points-step");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/rgba?\(/i);
  });
  it("editor styles in app.css", () => {
    const css = strip(readFileSync(resolve(here, "../../../app/ui/app.css"), "utf8"));
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.includes(".ob-points"));
    expect(rules.length).toBeGreaterThan(0);
    for (const m of rules) expect(m[2], m[1]).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
