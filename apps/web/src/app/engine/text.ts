import { font, LINE_HEIGHT, STICKY_MIN_FONT } from "./theme";

type Measure = (text: string, fontPx: number) => number;

let measureCtx: CanvasRenderingContext2D | null | undefined;
function getCtx(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  try {
    const jsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
    const c = typeof document !== "undefined" && !jsdom ? document.createElement("canvas") : null;
    // jsdom returns null for getContext; fall back to an estimate.
    measureCtx = c ? (c.getContext("2d") as CanvasRenderingContext2D | null) : null;
  } catch {
    measureCtx = null;
  }
  return measureCtx;
}

const widthCache = new Map<string, number>();
/** Width of `text` at a 100px reference font, scaled. */
export const measure: Measure = (text, fontPx) => {
  let w = widthCache.get(text);
  if (w === undefined) {
    const ctx = getCtx();
    if (ctx) {
      ctx.font = font(100);
      w = ctx.measureText(text).width;
    } else {
      w = text.length * 55;
    }
    if (widthCache.size > 50_000) widthCache.clear();
    widthCache.set(text, w);
  }
  return (w * fontPx) / 100;
};

export interface TextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  width: number;
  height: number;
}

const layoutCache = new Map<string, TextLayout>();

/** Wrap text into lines that fit `maxWidth` (Infinity = no wrapping). */
export function layoutText(text: string, fontSize: number, maxWidth: number): TextLayout {
  const key = `${fontSize}|${maxWidth}|${text}`;
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const lines: string[] = [];
  let width = 0;
  for (const para of text.split("\n")) {
    if (maxWidth === Infinity) {
      lines.push(para);
      width = Math.max(width, measure(para, fontSize));
      continue;
    }
    const words = para.split(/(\s+)/);
    let line = "";
    for (const word of words) {
      if (!word) continue;
      const next = line + word;
      if (measure(next, fontSize) <= maxWidth || !line) {
        if (!line && measure(word, fontSize) > maxWidth && !/^\s+$/.test(word)) {
          // Break a single long word by characters.
          let chunk = "";
          for (const ch of word) {
            if (measure(chunk + ch, fontSize) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else chunk += ch;
          }
          line = chunk;
        } else line = next;
      } else {
        lines.push(line.trimEnd());
        line = /^\s+$/.test(word) ? "" : word;
      }
    }
    lines.push(line.trimEnd());
  }
  for (const l of lines) width = Math.max(width, measure(l, fontSize));
  const lineHeight = fontSize * LINE_HEIGHT;
  const layout = { lines, fontSize, lineHeight, width, height: lines.length * lineHeight };
  if (layoutCache.size > 20_000) layoutCache.clear();
  layoutCache.set(key, layout);
  return layout;
}

/** Largest font (<= base, >= min) at which text fits in w x h; wraps at min size. */
export function fitText(text: string, base: number, w: number, h: number, min = STICKY_MIN_FONT): TextLayout {
  let size = base;
  while (size > min) {
    const l = layoutText(text, size, w);
    const longestWord = Math.max(0, ...text.split(/\s+/).map((t) => measure(t, size)));
    if (l.height <= h && longestWord <= w) return l;
    size = Math.max(min, Math.floor(size * 0.9));
  }
  return layoutText(text, min, w);
}
