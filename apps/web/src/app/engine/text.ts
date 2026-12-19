import { onThemeChange, STICKY_MIN_FONT } from "./theme";
import { cssFont, PLAIN, type TextStyle } from "./textStyle";

type Measure = (text: string, fontPx: number, st?: TextStyle) => number;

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
/** Width of `text` at a 100px reference font, scaled (plus the style's letter spacing). */
export const measure: Measure = (text, fontPx, st = PLAIN) => {
  const key = `${st.key}|${text}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    const ctx = getCtx();
    if (ctx) {
      ctx.font = cssFont(100, st);
      w = ctx.measureText(text).width;
    } else {
      w = text.length * 55;
    }
    if (widthCache.size > 50_000) widthCache.clear();
    // Tracking adds a fixed em amount after every glyph (as canvas/CSS letter-spacing do).
    if (st.letterSpacing) w += st.letterSpacing * 100 * [...text].length;
    widthCache.set(key, w);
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
const fitCache = new Map<string, TextLayout>();
/** Drop all text measurements (theme change, or a webfont finished loading). */
export function invalidateTextMetrics() {
  widthCache.clear();
  layoutCache.clear();
  fitCache.clear();
}
// Theme fonts change glyph widths: drop measurements on theme change.
onThemeChange(invalidateTextMetrics);

/** Wrap text into lines that fit `maxWidth` (Infinity = no wrapping). */
export function layoutText(text: string, fontSize: number, maxWidth: number, st: TextStyle = PLAIN): TextLayout {
  const key = `${st.key}|${fontSize}|${maxWidth}|${text}`;
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const layout = wrap(text, fontSize, maxWidth, st);
  if (layoutCache.size > 20_000) layoutCache.clear();
  layoutCache.set(key, layout);
  return layout;
}

/** Uncached layout (auto-fit trials use this so they don't flood the layout cache). */
function wrap(text: string, fontSize: number, maxWidth: number, st: TextStyle): TextLayout {
  const lines: string[] = [];
  let width = 0;
  for (const para of text.split("\n")) {
    if (maxWidth === Infinity) {
      lines.push(para);
      width = Math.max(width, measure(para, fontSize, st));
      continue;
    }
    const words = para.split(/(\s+)/);
    let line = "";
    for (const word of words) {
      if (!word) continue;
      const next = line + word;
      if (measure(next, fontSize, st) <= maxWidth || !line) {
        if (!line && measure(word, fontSize, st) > maxWidth && !/^\s+$/.test(word)) {
          // Break a single long word by characters.
          let chunk = "";
          for (const ch of word) {
            if (measure(chunk + ch, fontSize, st) > maxWidth && chunk) {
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
  for (const l of lines) width = Math.max(width, measure(l, fontSize, st));
  const lineHeight = fontSize * st.lineHeight;
  return { lines, fontSize, lineHeight, width, height: lines.length * lineHeight };
}

/** Largest font (<= base, >= min) at which text fits in w x h; wraps at min size. */
export function fitText(text: string, base: number, w: number, h: number, min = STICKY_MIN_FONT, st: TextStyle = PLAIN): TextLayout {
  let size = base;
  min = Math.min(min, base);
  while (size > min) {
    const l = layoutText(text, size, w, st);
    const longestWord = Math.max(0, ...text.split(/\s+/).map((t) => measure(t, size, st)));
    if (l.height <= h && longestWord <= w) return l;
    size = Math.max(min, Math.floor(size * 0.9));
  }
  return layoutText(text, min, w, st);
}

/** Widest single word of `text` at 100px (words can't wrap, so they bound the font size). */
function longestWord100(text: string, st: TextStyle): number {
  let w = 0;
  for (const word of text.split(/\s+/)) if (word) w = Math.max(w, measure(word, 100, st));
  return w;
}

/**
 * Auto-fit: the largest font in [min, max] (0.5px steps) at which `text`
 * wraps inside w x h with no word broken. Below `min` it wraps at `min`.
 * Empty text sizes like "Ag", so the caret doesn't jump on the first key.
 */
export function autoFitText(text: string, w: number, h: number, min: number, max: number, st: TextStyle = PLAIN): TextLayout {
  max = Math.max(min, max);
  const key = `${st.key}|${min}|${max}|${w}|${h}|${text}`;
  const hit = fitCache.get(key);
  if (hit) return hit;
  const sample = text.trim() ? text : "Ag";
  const word = longestWord100(sample, st);
  const fits = (size: number) => (word * size) / 100 <= w && wrap(sample, size, w, st).height <= h;
  // Wrapping only adds lines, so text whose one-line width needs more than w x h
  // of area can't fit: cap the search there (cuts trials for long text).
  // Words only (line breaks drop spaces), with 2% slack for kerning across words.
  const flat = sample.split(/\s+/).reduce((a, wd) => a + (wd ? measure(wd, 100, st) : 0), 0) * 0.98;
  const bound = flat > 0 ? Math.sqrt((100 * w * h) / (flat * st.lineHeight)) : max;
  const cap = Math.max(min, Math.min(max, Math.floor(bound * 2) / 2 + 0.5));
  // Binary search over half-pixel steps: lo always fits, hi never does.
  let best = min;
  if (fits(max)) best = max;
  else if (fits(min)) {
    const capFits = cap < max && fits(cap); // only if the bound was off (kerning)
    let lo = capFits ? cap * 2 : Math.round(min * 2);
    let hi = capFits ? Math.ceil(max * 2) : Math.ceil(cap * 2);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (fits(mid / 2)) lo = mid;
      else hi = mid;
    }
    best = lo / 2;
  }
  const layout = layoutText(text, best, w, st);
  if (fitCache.size > 20_000) fitCache.clear();
  fitCache.set(key, layout);
  return layout;
}
