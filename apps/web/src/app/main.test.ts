import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("app entry", () => {
  it("checks framing before any app module loads: its only static import is the framing check", () => {
    const src = readFileSync(join(__dirname, "main.ts"), "utf8");
    const statics = [...src.matchAll(/^\s*import\s[^(][^;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)].map((m) => m[1] ?? m[2]);
    expect(statics).toEqual(["../security/framing"]);
    expect(src).toMatch(/import\(["']\.\/boot["']\)/);
    expect(src.indexOf("framedBySameOrigin()")).toBeLessThan(src.indexOf('import("./boot")'));
  });
});
