/**
 * The join page must never load board code (plan 01, 3.4 and 8.4): walk every static and
 * dynamic import from src/join/main.tsx, following relative imports and @open-board/*
 * workspace sources, and check what it reaches. The built chunk graph is checked again
 * by scripts/check-join-bundle.mjs.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const repo = resolve(web, "../..");
// lib0: yjs's own dependency (already in the bundle); the schema uses its sha256 for quiz stamp signatures.
const ALLOWED = new Set(["react", "react-dom", "yjs", "y-webrtc", "y-protocols", "y-indexeddb", "zod", "lib0"]);

const SPEC = [
  /\bimport\s+(?:type\s+)?[^'"`;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s*from\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
];

function specifiers(src: string): string[] {
  const out: string[] = [];
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const re of SPEC) for (const m of code.matchAll(re)) out.push(m[1]!);
  return out;
}

function resolveFile(base: string): string | null {
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function workspace(spec: string): string | null {
  const m = /^@open-board\/([^/]+)(\/.*)?$/.exec(spec);
  if (!m) return null;
  const dir = resolve(repo, "packages", m[1]!);
  const pkg = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8")) as { exports?: Record<string, string>; main?: string };
  const sub = "." + (m[2] ?? "");
  const target = pkg.exports?.[sub] ?? (sub === "." ? pkg.main : undefined);
  if (!target) throw new Error(`${spec}: not exported`);
  return resolve(dir, target);
}

function walk(entry: string) {
  const files = new Set<string>();
  const bare = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    for (const spec of specifiers(readFileSync(file, "utf8"))) {
      if (spec.startsWith(".")) {
        if (/\.(css|json|svg)$/.test(spec)) {
          files.add(resolve(dirname(file), spec));
          continue;
        }
        const r = resolveFile(resolve(dirname(file), spec));
        if (!r) throw new Error(`${relative(repo, file)}: cannot resolve ${spec}`);
        stack.push(r);
      } else if (spec.startsWith("@open-board/")) {
        stack.push(workspace(spec)!);
      } else {
        const parts = spec.split("/");
        bare.add(spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!);
      }
    }
  }
  return { files: [...files].map((f) => relative(repo, f).replace(/\\/g, "/")), bare };
}

describe("join page import graph", () => {
  const { files, bare } = walk(resolve(web, "src/join/main.tsx"));

  it("reaches the join modules (the walker works)", () => {
    expect(files).toContain("apps/web/src/join/JoinApp.tsx");
    expect(files).toContain("apps/web/src/join/client.ts");
    expect(files).toContain("apps/web/src/engage/kinds/join.ts");
    expect(files.some((f) => f.startsWith("packages/schema/src/engage/"))).toBe(true);
  });

  it("imports nothing under src/app/", () => {
    expect(files.filter((f) => f.startsWith("apps/web/src/app/"))).toEqual([]);
  });

  it("does not import the canvas or editor kind registries", () => {
    expect(files.filter((f) => /engage\/kinds\/(canvas|editor)\.tsx?$/.test(f))).toEqual([]);
  });

  it("does not import board-only kind modules (editors, canvas cards, panels, review)", () => {
    expect(files.filter((f) => /engage\/kinds\/[^/]+\/(Editor|AreaEditor|card|Panel|Review)\./.test(f))).toEqual([]);
  });

  it("uses only allowed packages", () => {
    expect([...bare].filter((b) => !ALLOWED.has(b))).toEqual([]);
    expect(bare.has("lean-qr")).toBe(false);
  });
});

describe("join page html", () => {
  const html = readFileSync(resolve(web, "join/index.html"), "utf8");

  it("has noindex and no inline script", () => {
    // Parse with the DOM (jsdom), not a regex.
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    const scripts = [...doc.querySelectorAll("script")];
    expect(scripts.length).toBe(1);
    expect(scripts[0]!.getAttribute("src")).toBe("/src/join/main.tsx");
    expect(scripts[0]!.textContent!.trim()).toBe("");
  });

  it("the landing page still has no module script", () => {
    const landing = readFileSync(resolve(web, "index.html"), "utf8");
    expect(landing).not.toMatch(/<script[^>]*type="module"/);
  });
});
