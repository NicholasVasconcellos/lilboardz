import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Session chips and panels must follow the active theme: colours come from the
 * --ob-* tokens (set per theme by themeChrome.ts), never hardcoded hex values.
 */
const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../app.css"), "utf8");

/** [selector list, body] for every top-level rule (comments stripped). */
function rules(src: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(re)) out.push([m[1]!.trim(), m[2]!]);
  return out;
}

const THEMED = /\.ob-chip|\.ob-result\b|\.ob-result-|\.ob-present-btn|\.ob-reaction:hover|\.ob-poll|\.ob-people \.ob-avatar/;

describe("session chip theming", () => {
  const themed = rules(css).filter(([sel]) => THEMED.test(sel));

  it("finds the chip, result, present and poll rules", () => {
    const sels = new Set(themed.flatMap(([s]) => s.split(",").map((x) => x.trim())));
    for (const s of [".ob-chip", ".ob-chip-btn", ".ob-chip-primary", ".ob-result", ".ob-result-n", ".ob-present-btn", ".ob-reaction:hover", ".ob-poll-option"]) {
      expect(sels.has(s), s).toBe(true);
    }
  });

  it("uses theme tokens, not hex colours", () => {
    for (const [sel, body] of themed) {
      expect(body, sel).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });

  it("chips get the panel surface and ink", () => {
    const chip = themed.find(([s]) => s === ".ob-chip")?.[1] ?? "";
    expect(chip).toContain("var(--ob-panel)");
    expect(chip).toContain("var(--ob-ink)");
  });
});
