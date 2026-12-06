/**
 * Word cloud card body (plan 04, 3.1 and 3.2): the cloud centered in the card body, a muted
 * "+N more words" line when words were left out, and the empty / draft hints. Theme colors
 * only; low-contrast word colors fall back to the theme ink.
 */
import {
  CLOUD_COLORS, CLOUD_VH, cloudWidth, layoutCloud, WORDCLOUD_LAYOUT_VERSION,
  type CloudLayout, type WordCloudDef, type WordCloudResults,
} from "@open-board/schema/engage";
import { glassOver, luminance, shade } from "../../../app/engine/effects";
import { ACTIVE_THEME, CANVAS_BG, FONT_FAMILY, PALETTE } from "../../../app/engine/theme";
import { prefersReducedMotion, requestCardFrame } from "../frame";
import type { CardEnv, KindCanvasUI } from "../types";
import { cloudSvg, escXml as esc, paintCloud, type PaintOpts } from "./paint";
import { tweenPoses } from "./tween";

export const DRAFT_HINT = "Words appear here. More people, bigger word.";
export const EMPTY_HINT = "Waiting for words...";
const MORE_PX = 12;
const MORE_H = 22;

export const moreText = (n: number) => (n === 1 ? "+1 more word" : `+${n} more words`);

const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/**
 * The colors the card surface reads as (activityCard drawSurface: PALETTE.white.semi with the
 * theme's geo effects): glass is the tint over the board, a gradient spans its two ends.
 */
export function cardSurfaceColors(): string[] {
  const tok = ACTIVE_THEME.geo;
  const fill = PALETTE.white.semi;
  if (tok.glass) return [glassOver(fill, tok.glass.alpha, CANVAS_BG)];
  if (tok.gradient) return [shade(fill, tok.gradient.lighten), shade(fill, -tok.gradient.darken)];
  return [fill];
}

/** Word colors for the active theme; colors under 3:1 against any part of the card become the ink. */
export function cloudColors(ink: string): string[] {
  const bgs = cardSurfaceColors();
  return CLOUD_COLORS.map((c) => {
    const v = PALETTE[c].solid;
    return bgs.some((bg) => contrast(v, bg) < 3) ? ink : v;
  });
}

/** Virtual cloud widths step by this much, so resizing a card lays the cloud out again only every 50 units. */
export const CLOUD_WIDTH_STEP = 50;
const quantWidth = (w: number, h: number) => Math.round(cloudWidth(w, h) / CLOUD_WIDTH_STEP) * CLOUD_WIDTH_STEP;

// Layouts by word content (a new results object with the same words, e.g. only the answer count
// changed, reuses the layout) and quantized width. The words key is computed once per results object.
const wordsKeys = new WeakMap<object, string>();
const layouts = new Map<string, CloudLayout>();
const MAX_LAYOUTS = 16;
function wordsKey(results: WordCloudResults): string {
  let k = wordsKeys.get(results);
  if (k === undefined) {
    k = JSON.stringify(results.words.map((w) => [w.key, w.text, w.count]));
    wordsKeys.set(results, k);
  }
  return k;
}
export function cloudLayoutFor(results: WordCloudResults, def: WordCloudDef, w: number, h: number): CloudLayout {
  const vw = quantWidth(w, h);
  const key = `${WORDCLOUD_LAYOUT_VERSION}|${vw}|${def.maxWords}|${wordsKey(results)}`;
  let l = layouts.get(key);
  if (!l) {
    // The layout box has the quantized aspect (vw x CLOUD_VH); painting fits it into the card.
    l = layoutCloud(results.words, vw, CLOUD_VH, def.maxWords);
    if (layouts.size >= MAX_LAYOUTS) layouts.delete(layouts.keys().next().value!);
    layouts.set(key, l);
  }
  return l;
}

// Glyph widths at 100 px, per font family (cleared when the family changes).
let widthFamily = "";
const widths = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null | undefined;
function measure100(ctx: CanvasRenderingContext2D | null, family: string, text: string): number {
  if (family !== widthFamily) {
    widths.clear();
    widthFamily = family;
  }
  let w = widths.get(text);
  if (w !== undefined) return w;
  if (!ctx) {
    if (measureCtx === undefined) {
      try {
        measureCtx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
      } catch {
        measureCtx = null;
      }
    }
    ctx = measureCtx;
  }
  if (!ctx) return 0;
  ctx.save();
  ctx.font = `700 100px ${family}`;
  w = ctx.measureText(text).width || 0;
  ctx.restore();
  if (widths.size > 2000) widths.clear();
  widths.set(text, w);
  return w;
}

interface Parts {
  layout: CloudLayout | null;
  hint: string | null;
  more: string | null;
  cloud: { x: number; y: number; w: number; h: number };
}
function parts(def: WordCloudDef, results: WordCloudResults | null, env: CardEnv): Parts {
  const box = { x: env.x, y: env.y, w: env.w, h: env.h };
  if (!results) return { layout: null, hint: DRAFT_HINT, more: null, cloud: box };
  if (!results.words.length) return { layout: null, hint: EMPTY_HINT, more: null, cloud: box };
  const first = cloudLayoutFor(results, def, env.w, env.h);
  if (results.unique <= first.items.length) return { layout: first, hint: null, more: null, cloud: box };
  const cloud = { ...box, h: Math.max(1, box.h - MORE_H) };
  const layout = cloudLayoutFor(results, def, cloud.w, cloud.h);
  return { layout, hint: null, more: moreText(results.unique - layout.items.length), cloud };
}

const opts = (env: CardEnv, ctx: CanvasRenderingContext2D | null): PaintOpts => {
  const family = FONT_FAMILY;
  return { fontFamily: family, colors: cloudColors(env.ink), ink: env.ink, zoom: env.zoom, measure100: (t) => measure100(ctx, family, t) };
};

export const wordcloudCard: KindCanvasUI<WordCloudDef, WordCloudResults> = {
  kind: "wordcloud",
  drawCard(ctx, def, results, env) {
    const p = parts(def, results, env);
    if (p.hint) {
      ctx.font = env.font(14);
      ctx.fillStyle = env.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.hint, env.x + env.w / 2, env.y + env.h / 2);
      return;
    }
    const layout = p.layout!;
    const animate = env.animate === true && !prefersReducedMotion();
    const t = tweenPoses(env.id, layout, typeof performance !== "undefined" ? performance.now() : 0, animate);
    paintCloud(ctx, layout, t.poses, p.cloud, opts(env, ctx));
    if (t.active) requestCardFrame();
    if (p.more) {
      ctx.font = env.font(MORE_PX);
      ctx.fillStyle = env.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.more, env.x + env.w / 2, env.y + env.h - MORE_H / 2);
    }
  },
  cardSvg(def, results, env) {
    const p = parts(def, results, env);
    const line = (text: string, y: number, px: number) =>
      `<text x="${env.x + env.w / 2}" y="${y}" font-size="${px}" fill="${esc(env.muted)}" text-anchor="middle" dominant-baseline="central">${esc(text)}</text>`;
    if (p.hint) return line(p.hint, env.y + env.h / 2, 14);
    const layout = p.layout!;
    const poses = tweenPoses(undefined, layout, 0, false).poses;
    let out = cloudSvg(layout, poses, p.cloud, opts(env, null), esc);
    if (p.more) out += line(p.more, env.y + env.h - MORE_H / 2, MORE_PX);
    return out;
  },
  summary(_def, results) {
    if (!results || !results.words.length) return "No words yet";
    const top = results.words.slice(0, 3).map((w) => `${w.text} (${w.count})`).join(", ");
    return `${results.unique} ${results.unique === 1 ? "word" : "words"}: ${top}`;
  },
};
