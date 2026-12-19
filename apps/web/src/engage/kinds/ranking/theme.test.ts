import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** Ranking styles follow the active theme: colours from --ob-* tokens only (plan 06, 3.6). */
const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "ranking.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("ranking.css theming", () => {
  it("has the ranking rules", () => {
    for (const s of [".ob-rank-row", ".ob-rank-btn", ".ob-rank-badge", ".ob-rank-fill"]) expect(css).toContain(s);
  });

  it("colours come from --ob-* tokens only (no hex, rgb or named colours)", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/i);
    const COLOR_PROPS = /(?:^|[;{])\s*(color|background(?:-color)?|border(?:-color)?|outline|box-shadow|fill|stroke)\s*:\s*([^;}]+)/g;
    for (const m of css.matchAll(COLOR_PROPS)) {
      const value = m[2]!.replace(/var\(--ob-[a-z-]+(?:,[^)]*)?\)/g, "").replace(/\b(none|0|transparent|inherit|currentColor|dashed|solid|\d+(\.\d+)?px)\b/g, "").trim();
      expect(value, `${m[1]}: ${m[2]}`).toBe("");
    }
  });

  it("touch targets: answer and editor buttons are at least 44 px", () => {
    for (const sel of [".ob-rank-btn", ".ob-rank-edit-btn"]) {
      const rule = new RegExp(`\\${sel} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
      expect(rule, sel).toMatch(/min-width: 44px/);
      expect(rule, sel).toMatch(/min-height: 44px/);
    }
  });
});
