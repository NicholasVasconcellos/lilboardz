import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { KEYMAP, type KeyBinding } from "@open-board/schema/keymap";
import { renderShortcutsPage } from "./shortcutsPage";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const pages = [
  "index.html",
  "faq/index.html",
  "vs/excalidraw/index.html",
  "vs/tldraw/index.html",
  "vs/miro/index.html",
  "vs/figjam/index.html",
  "self-hosted-whiteboard/index.html",
  "brainstorming/index.html",
  "retrospective/index.html",
  "shortcuts/index.html",
];

describe("static site pages", () => {
  for (const page of pages) {
    const html = readFileSync(resolve(root, page), "utf8");
    it(`${page}: one h1, landmarks, no scripts, no em dashes`, () => {
      expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
      expect(html).toContain("<main");
      expect(html).toContain("<header");
      expect(html).toContain("<footer");
      expect(html).toMatch(/<title>[^<]{1,60}<\/title>/);
      expect(html).not.toMatch(/<script(?![^>]*application\/ld\+json)/);
      expect(html).not.toContain("—");
      expect(html).toContain("Lil Boardz");
    });
  }
});

describe("shortcuts page", () => {
  const html = readFileSync(resolve(root, "shortcuts/index.html"), "utf8");
  it("is up to date (run: npm run gen:shortcuts -w @open-board/web)", () => {
    expect(html).toBe(renderShortcutsPage());
  });
  it("lists every listed entry", () => {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    for (const b of (KEYMAP as readonly KeyBinding[]).filter((x) => x.listed !== false)) {
      expect(html, b.id).toContain(`<th scope="row">${esc(b.label)}`);
    }
  });
  it("is in the sitemap", () => {
    expect(readFileSync(resolve(root, "public/sitemap.xml"), "utf8")).toContain("https://lilboardz.com/shortcuts/");
  });
});
