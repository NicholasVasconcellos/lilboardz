/**
 * Embed bundled theme webfonts (Paper: Patrick Hand, Caveat) in exported SVG, so the file
 * renders the same outside the app. Fonts are self-hosted assets (same origin, CSP
 * `connect-src 'self'`): fetched at export, base64-inlined as `@font-face` in `<style>`.
 */
import patrickHand400 from "../ui/themes/fonts/patrick-hand-latin-400-normal.woff2?url";
import caveat400 from "../ui/themes/fonts/caveat-latin-400-normal.woff2?url";
import caveat700 from "../ui/themes/fonts/caveat-latin-700-normal.woff2?url";

export interface BundledFace {
  family: string;
  weight: number;
  url: string;
}

/** Every font file shipped with the app (keep in sync with the themes' `@font-face` rules). */
export const BUNDLED_FACES: readonly BundledFace[] = [
  { family: "Patrick Hand", weight: 400, url: patrickHand400 },
  { family: "Caveat", weight: 400, url: caveat400 },
  { family: "Caveat", weight: 700, url: caveat700 },
];

const unquote = (f: string) => f.trim().replace(/^["']|["']$/g, "").toLowerCase();
const unescapeXml = (s: string) =>
  s.replace(/&(quot|apos|amp|lt|gt);/g, (_, e: string) => ({ quot: '"', apos: "'", amp: "&", lt: "<", gt: ">" })[e]!);

/**
 * Bundled faces an SVG string draws with: each element's `font-family` stack (all entries, as
 * the viewer may lack the first) paired with its `font-weight` (default 400; closest face wins).
 */
export function usedFaces(svg: string, faces: readonly BundledFace[] = BUNDLED_FACES): BundledFace[] {
  const out = new Set<BundledFace>();
  for (const tag of svg.match(/<[a-zA-Z][^>]*\sfont-family="[^"]*"[^>]*>/g) ?? []) {
    const stack = unescapeXml(/\sfont-family="([^"]*)"/.exec(tag)![1]!);
    const w = /\sfont-weight="(\d+|bold|normal)"/.exec(tag)?.[1];
    const weight = w === "bold" ? 700 : w && w !== "normal" ? Number(w) : 400;
    for (const fam of stack.split(",").map(unquote)) {
      const cands = faces.filter((f) => f.family.toLowerCase() === fam);
      if (!cands.length) continue;
      out.add(cands.reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a)));
    }
  }
  return faces.filter((f) => out.has(f));
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const cache = new Map<string, Promise<string | null>>();
/** Max wait per font file; a stalled fetch (blackholed proxy, captive portal) must not hang export. */
export const FONT_FETCH_TIMEOUT = 5000;
/** Base64 of a font file, or null on failure or timeout (not cached, so a later export retries). */
function fetchFont(url: string, fetchFn: typeof fetch, timeout: number): Promise<string | null> {
  let p = cache.get(url);
  if (!p) {
    const ctl = typeof AbortController === "undefined" ? null : new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, rej) => {
      timer = setTimeout(() => {
        ctl?.abort();
        rej(new Error("timeout"));
      }, timeout);
    });
    p = Promise.race([
      fetchFn(url, ctl ? { signal: ctl.signal } : undefined)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then(toBase64),
      timedOut,
    ])
      .catch(() => {
        cache.delete(url);
        return null;
      })
      .finally(() => clearTimeout(timer));
    cache.set(url, p);
  }
  return p;
}

/** Test hook: forget fetched fonts. */
export function clearFontCache() {
  cache.clear();
}

/**
 * `<style>` block with base64 `@font-face` rules for the bundled fonts the SVG uses ("" if none).
 * A face whose fetch fails or takes over `timeout` ms is skipped (the viewer falls back to the
 * stack); never rejects.
 */
export async function svgFontStyle(svg: string, fetchFn: typeof fetch = fetch, timeout = FONT_FETCH_TIMEOUT): Promise<string> {
  const faces = usedFaces(svg);
  if (!faces.length) return "";
  const data = await Promise.all(faces.map((f) => fetchFont(f.url, fetchFn, timeout)));
  const rules = faces
    .map((f, i) => data[i] && `@font-face{font-family:"${f.family}";font-style:normal;font-weight:${f.weight};src:url(data:font/woff2;base64,${data[i]}) format("woff2");}`)
    .filter(Boolean);
  return rules.length ? `<defs><style>${rules.join("")}</style></defs>\n` : "";
}
