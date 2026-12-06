/**
 * Deterministic word cloud layout (plan 04, 4.5). Pure integer-ish math: identical boxes on
 * every client and in Node. Never measures text: widths come from a fixed table, and painters
 * shrink glyphs that are wider than their box.
 *
 * Banned here (source test): trig/sqrt/pow/log/exp/random from Math, Intl, locale methods,
 * Date, Unicode property regex classes, DOM, text measuring.
 */

export const WORDCLOUD_LAYOUT_VERSION = 3; // bump when any constant or the width table changes

export interface CloudWord {
  key: string;
  text: string;
  count: number;
}
export interface CloudItem extends CloudWord {
  /** Box in virtual units, top-left origin. Includes PAD on every side. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Font size in virtual units. */
  font: number;
  /** Index into CLOUD_COLORS. */
  color: number;
}
export interface CloudLayout {
  vw: number;
  vh: number;
  items: CloudItem[];
  skipped: number;
}

export const CLOUD_VH = 600;
export const CLOUD_PAD = 6;
const STEP = 8;
/**
 * Largest first: a sparse cloud grows to fill the card (v1 started at 1, so a few dozen words
 * left most of them at the minimum font and only the top words were readable on the board).
 */
const SCALES = [2, 1.6, 1.25, 1, 0.8, 0.64, 0.5, 0.4];
const MAX_FONT = 132;
const MIN_FONT = 30;
const COLORS = 8;

/** 32-bit FNV-1a over UTF-16 code units. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const NARROW = new Set([..."iljtfrI.,'!|:;()[]- "]);
const EXTRA_WIDE = new Set([..."mwMW@%"]);

function advance(ch: string): number {
  const c = ch.codePointAt(0)!;
  if ((c >= 0x300 && c <= 0x36f) || c === 0x200c || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0x1f3fb && c <= 0x1f3ff)) return 0;
  if (
    (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ||
    (c >= 0x1f000 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd)
  ) return 1050;
  if (NARROW.has(ch)) return 340;
  if (EXTRA_WIDE.has(ch)) return 900;
  if (c >= 0x41 && c <= 0x5a) return 720;
  if (c >= 0x30 && c <= 0x39) return 620;
  if (c >= 0x61 && c <= 0x7a) return 600;
  return 640;
}

/** Text width in virtual units (bold sans, a little generous). Integer. */
export function estimateWidth(text: string, font: number): number {
  let sum = 0;
  for (const ch of text) sum += advance(ch);
  return Math.ceil((sum * font) / 1000);
}

/** `text` cut with an ellipsis so its box (with PAD) fits `maxW` at `font`. */
function ellipsize(text: string, font: number, maxW: number): string {
  const chars = [...text];
  for (let n = chars.length - 1; n > 0; n--) {
    const t = chars.slice(0, n).join("").trimEnd() + "\u2026";
    if (estimateWidth(t, font) + 2 * CLOUD_PAD <= maxW) return t;
  }
  return "\u2026";
}

/** Virtual box width for a body of w x h. */
export function cloudWidth(w: number, h: number): number {
  if (!(w > 0) || !(h > 0)) return CLOUD_VH;
  return Math.min(1800, Math.max(300, Math.round((CLOUD_VH * w) / h)));
}

/** Square spiral offsets, ring by ring, fixed order. Cached per ring count. */
const spirals = new Map<number, Int16Array>();
function spiral(rings: number): Int16Array {
  let s = spirals.get(rings);
  if (s) return s;
  const out: number[] = [0, 0];
  for (let r = 1; r <= rings; r++) {
    for (let x = -r; x <= r; x++) out.push(x, -r); // top, left to right
    for (let y = -r + 1; y <= r; y++) out.push(r, y); // right, top to bottom
    for (let x = r - 1; x >= -r; x--) out.push(x, r); // bottom, right to left
    for (let y = r - 1; y >= -r + 1; y--) out.push(-r, y); // left, bottom to top
  }
  s = Int16Array.from(out);
  spirals.set(rings, s);
  return s;
}

const byCountThenKey = (a: CloudWord, b: CloudWord) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * Lay out the top `maxWords` words in a virtual box with the aspect of w x h. The first scale
 * that places every word wins; otherwise the last attempt is returned with `skipped > 0`. On that
 * last attempt, words wider than the box are cut with an ellipsis (`text` then differs from the word's).
 */
export function layoutCloud(words: readonly CloudWord[], w: number, h: number, maxWords: number): CloudLayout {
  const vh = CLOUD_VH;
  const vw = cloudWidth(w, h);
  const list = [...words].sort(byCountThenKey).slice(0, Math.max(0, maxWords));
  if (!list.length) return { vw, vh, items: [], skipped: 0 };
  const maxC = list[0]!.count;
  const minC = list[list.length - 1]!.count;
  // Plan ring count, capped where every further ring is fully outside the box: the x step scales
  // with vw / vh, so both axes leave the box once r * STEP > 0.6 * vh (start offset <= 10%, plus
  // rounding). Same layouts; wide boxes stop scanning ~50k dead spiral points per unplaced word.
  const rings = Math.min(Math.ceil(Math.max(vw, vh) / 2 / STEP) + 1, Math.ceil((0.6 * vh + 2) / STEP) + 1);
  const sp = spiral(rings);
  const xStep = (STEP * vw) / vh;
  let last: CloudLayout = { vw, vh, items: [], skipped: list.length };
  for (let si = 0; si < SCALES.length; si++) {
    const k = SCALES[si]!;
    const final = si === SCALES.length - 1;
    let maxF = Math.round(MAX_FONT * k);
    const minF = Math.round(MIN_FONT * k);
    while (maxF > minF && estimateWidth(list[0]!.text, maxF) + 2 * CLOUD_PAD > 0.8 * vw) maxF -= 2;
    const items: CloudItem[] = [];
    let skipped = 0;
    for (let i = 0; i < list.length; i++) {
      const word = list[i]!;
      const t = maxC === minC ? (list.length <= 12 ? 0.5 : 0.2) : (word.count - minC) / (maxC - minC);
      const font = Math.round(minF + (maxF - minF) * t);
      let text = word.text;
      let bw = estimateWidth(text, font) + 2 * CLOUD_PAD;
      const bh = Math.round(font * 1.15) + 2;
      // Last resort: a word wider than the whole box at the smallest scale is cut with an ellipsis,
      // so a narrow card never ends up blank (only "+N more words").
      if (final && bw > vw) {
        text = ellipsize(text, font, vw);
        bw = estimateWidth(text, font) + 2 * CLOUD_PAD;
      }
      if (bw > vw || bh > vh) {
        skipped++;
        if (!final) break; // this scale already failed; only the last one reports a partial layout
        continue;
      }
      const hsh = fnv1a(word.key);
      const sx = i === 0 ? 0 : Math.round((((hsh % 201) - 100) * vw) / 1000);
      const sy = i === 0 ? 0 : Math.round(((((hsh >>> 8) % 201) - 100) * vh) / 1000);
      let blocker: CloudItem | null = null;
      let placed = false;
      for (let p = 0; p < sp.length; p += 2) {
        const cx = Math.round(vw / 2 + sx + sp[p]! * xStep);
        const cy = Math.round(vh / 2 + sy + sp[p + 1]! * STEP);
        const x = cx - (bw >> 1);
        const y = cy - (bh >> 1);
        if (x < 0 || y < 0 || x + bw > vw || y + bh > vh) continue;
        if (blocker && x < blocker.x + blocker.w && blocker.x < x + bw && y < blocker.y + blocker.h && blocker.y < y + bh) continue;
        blocker = null;
        for (const o of items) {
          if (x < o.x + o.w && o.x < x + bw && y < o.y + o.h && o.y < y + bh) {
            blocker = o;
            break;
          }
        }
        if (blocker) continue;
        items.push({ key: word.key, text, count: word.count, x, y, w: bw, h: bh, font, color: hsh % COLORS });
        placed = true;
        break;
      }
      if (!placed) {
        skipped++;
        if (!final) break;
      }
    }
    if (skipped === 0) return { vw, vh, items, skipped };
    last = { vw, vh, items, skipped: list.length - items.length };
  }
  return last;
}
