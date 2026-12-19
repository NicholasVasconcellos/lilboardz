import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// jsdom can't compute stacking, so this pins the CSS contract instead: one z-index scale,
// board-space layers below every chrome layer.
const dir = __dirname;
const appCss = readFileSync(join(dir, "app.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const themeCss = readdirSync(join(dir, "themes"))
  .filter((f) => f.endsWith(".css"))
  .map((f) => readFileSync(join(dir, "themes", f), "utf8"));

const ORDER = ["board", "board-ui", "reactions", "floating", "bar", "panel", "popover", "context-menu", "dialog", "toast"];

function tokens(): Record<string, number> {
  const root = /:root\s*\{([^}]*)\}/.exec(appCss)?.[1] ?? "";
  const out: Record<string, number> = {};
  for (const m of root.matchAll(/--ob-z-([\w-]+):\s*(-?\d+)/g)) out[m[1]!] = Number(m[2]);
  return out;
}

/** z-index token used by the rule whose selector list contains `sel`. */
function zFor(sel: string): string | undefined {
  for (const m of appCss.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const sels = m[1]!.split(",").map((s) => s.trim());
    const z = /z-index:\s*var\(--ob-z-([\w-]+)\)/.exec(m[2]!)?.[1];
    if (z && sels.includes(sel)) return z;
  }
  return undefined;
}

describe("layer scale", () => {
  it("defines strictly increasing tiers", () => {
    const t = tokens();
    const vals = ORDER.map((k) => t[k]);
    expect(vals.every((v) => typeof v === "number")).toBe(true);
    for (let i = 1; i < vals.length; i++) expect(vals[i]!).toBeGreaterThan(vals[i - 1]!);
  });

  it("uses only scale tokens for z-index", () => {
    const outsideRoot = appCss.replace(/:root\s*\{[^}]*\}/, "");
    const all = [...outsideRoot.matchAll(/z-index:\s*([^;}]+)/g)].map((m) => m[1]!.trim());
    expect(all.length).toBeGreaterThan(0);
    for (const v of all) expect(v).toMatch(/^var\(--ob-z-[\w-]+\)$/);
  });

  it("keeps z-index out of theme CSS", () => {
    for (const css of themeCss) expect(css).not.toMatch(/z-index/);
  });

  it("puts board-space layers below all chrome", () => {
    const t = tokens();
    const board = [".ob-stage", ".ob-cmt-layer", ".ob-reaction-layer"].map((s) => t[zFor(s)!]!);
    const chrome = [
      ".ob-topleft", ".ob-topright", ".ob-zoombar", ".ob-toolbar-wrap", ".ob-stylebar", ".ob-minimap",
      ".ob-contextbar", ".ob-center-stack", ".ob-follow", ".ob-welcome", ".ob-cmt-toggle", ".ob-presenter",
      ".ob-sidebar", ".ob-shapes", ".ob-panel", ".ob-cmt-panel", ".ob-kb-panel", ".ob-cm-wrap", ".ob-scrim", ".ob-toast-region",
    ];
    for (const s of chrome) {
      const z = zFor(s);
      expect(z, s).toBeDefined();
      expect(t[z!]!, s).toBeGreaterThan(Math.max(...board));
    }
  });

  it("lifts a layer holding an open popup above other chrome", () => {
    const lift = /\.ob-root > :has\(:is\(([^)]*)\)\)\s*\{\s*z-index:\s*var\(--ob-z-popover\)/.exec(appCss);
    expect(lift).not.toBeNull();
    expect(lift![1]).toContain(".ob-menu");
    // Popups inside the comment layer must never lift the board layer over chrome.
    expect(lift![1]).not.toMatch(/\.ob-cmt-(pop|card|pin|anchor)/);
  });
});
