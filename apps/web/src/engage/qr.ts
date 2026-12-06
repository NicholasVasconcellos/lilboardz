/**
 * QR codes for join links (plan 01, 3.4). Uses lean-qr for the matrix only; drawing
 * is ours (canvas rects or one SVG path). Never the library's DOM or string renderers.
 *
 * Neither function adds a quiet zone: callers draw a white tile of `size + 2 * QR_QUIET`
 * modules and place the code `QR_QUIET` modules in from its edge.
 */
import { correction, generate } from "lean-qr";

/** Quiet zone callers leave around the code, in modules. */
export const QR_QUIET = 4;

export interface QrMatrix {
  /** Modules per side (no quiet zone). */
  size: number;
  /** Row-major: dark[y * size + x]. */
  dark: boolean[];
}

const cache = new Map<string, QrMatrix>();

/** Boolean module matrix for `text`, error correction M (or higher when it fits for free). */
export function qrMatrix(text: string): QrMatrix {
  const hit = cache.get(text);
  if (hit) return hit;
  const code = generate(text, { minCorrectionLevel: correction.M });
  const size = code.size;
  const dark: boolean[] = new Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) dark[y * size + x] = code.get(x, y);
  const m = { size, dark };
  if (cache.size > 32) cache.clear();
  cache.set(text, m);
  return m;
}

/**
 * One SVG path for the dark modules, in module units (0..size, no quiet zone).
 * Each horizontal run of dark modules is one `M x y hN v1 h-N z` rectangle.
 */
export function qrPath(text: string): { size: number; d: string } {
  const { size, dark } = qrMatrix(text);
  const parts: string[] = [];
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!dark[y * size + x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < size && dark[y * size + end]) end++;
      const run = end - x;
      parts.push(`M${x} ${y}h${run}v1h-${run}z`);
      x = end;
    }
  }
  return { size, d: parts.join("") };
}

/** Join link for an engage id: `${origin}${BASE_URL}join/#${engageId}`. */
export function joinUrl(engageId: string): string {
  const origin = typeof location !== "undefined" ? location.origin : "";
  return `${origin}${import.meta.env.BASE_URL}join/#${engageId}`;
}

/** The link as shown to people: without the scheme. */
export const displayLink = (url: string) => url.replace(/^https?:\/\//, "");
