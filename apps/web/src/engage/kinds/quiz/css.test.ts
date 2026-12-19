import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("quiz CSS uses theme tokens only", () => {
  it("no hardcoded colors", () => {
    const css = strip(readFileSync(resolve(here, "quiz.css"), "utf8"));
    expect(css).toContain(".ob-quiz-option");
    expect(css).toContain(".ob-lb-row");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/rgba?\(/i);
  });
});
