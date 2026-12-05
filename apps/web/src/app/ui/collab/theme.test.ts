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

const THEMED = /\.ob-chip|\.ob-result\b|\.ob-result-|\.ob-present-btn|\.ob-reaction:hover|\.ob-poll|\.ob-people \.ob-avatar|\.ob-engage|\.ob-wc/;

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

describe("engage theming", () => {
  const engage = rules(css).filter(([sel]) => /\.ob-engage/.test(sel));

  it("finds the engage panel, bar, list and join view rules", () => {
    const sels = new Set(engage.flatMap(([s]) => s.split(",").map((x) => x.trim())));
    for (const s of [".ob-engage-bar", ".ob-engage-item", ".ob-engage-pill", ".ob-engage-scrim", ".ob-engage-full", ".ob-engage-confirm"]) {
      expect(sels.has(s), s).toBe(true);
    }
  });

  it("colours come from --ob-* tokens only (no hex, rgb or named colours)", () => {
    const COLOR_PROPS = /(?:^|;)\s*(color|background(?:-color)?|border(?:-color)?|outline|box-shadow|fill|stroke)\s*:\s*([^;]+)/g;
    for (const [sel, body] of engage) {
      expect(body, sel).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(body, sel).not.toMatch(/\brgba?\(|\bhsla?\(/i);
      for (const m of body.matchAll(COLOR_PROPS)) {
        const v = m[2]!.trim();
        // Keywords and sizes are fine; any colour must be a token.
        const colourish = v.replace(/var\(--ob-[\w-]+\)/g, "").replace(/\d+(\.\d+)?(px|%|em)?/g, "").replace(/\b(none|transparent|currentColor|inherit|solid|in|srgb|color-mix)\b/gi, "");
        expect(colourish.replace(/[\s(),]/g, ""), `${sel} ${m[1]}`).toBe("");
      }
    }
  });

  it("the full-screen join view uses the panel surface and ink", () => {
    const full = engage.find(([s]) => s === ".ob-engage-full")?.[1] ?? "";
    expect(full).toContain("var(--ob-panel)");
    expect(full).toContain("var(--ob-ink)");
  });
});
