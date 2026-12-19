/**
 * Card body for the `points` kind (plan 10, 3.2): one row per item with a colour dot, the item
 * text, a bar and the average. Rows are in rank order once results exist, else in def order.
 * Bars are relative to the top item. Palette colours only; text through fillText / escaped SVG.
 */
import { formatPoints, MAX_POINTS_ITEM_TEXT, rankPoints, type PointsDef, type PointsResults, type RankedPointsItem } from "@open-board/schema/engage";
import { cleanText } from "@open-board/schema/collab";
import { esc } from "../../../app/engine/export";
import { measure } from "../../../app/engine/text";
import { textStyleOf } from "../../../app/engine/textStyle";
import { PALETTE } from "../../../app/engine/theme";
import type { CardEnv, KindCanvasUI } from "../types";

const ELLIPSIS = "…";
/** Row height (page px) at most; rows shrink to fit the body. */
export const POINTS_ROW_MAX = 44;
const GAP = 6;
const FONT_MIN = 9;
const n = (v: number) => (Math.round(v * 100) / 100).toString();

export interface PointsRow {
  id: string;
  text: string;
  color: RankedPointsItem["color"];
  /** null: no value drawn (draft). */
  value: string | null;
  /** 0..1 of the track. */
  share: number;
  top: boolean;
}

/** Rows to draw: rank order with results, def order without (or with no answers yet, plan 3.2). */
export function pointsRows(def: PointsDef, results: PointsResults | null): PointsRow[] {
  const ranked = rankPoints(def, results);
  if (!results || results.respondents === 0) {
    const byId = new Map(ranked.map((r) => [r.id, r]));
    return def.items.map((it) => ({ id: it.id, text: cleanText(it.text, MAX_POINTS_ITEM_TEXT), color: byId.get(it.id)!.color, value: null, share: 0, top: false }));
  }
  const max = Math.max(0, ...ranked.map((r) => r.sum));
  return ranked.map((r) => ({
    id: r.id,
    text: cleanText(r.text, MAX_POINTS_ITEM_TEXT),
    color: r.color,
    value: formatPoints(r.avg),
    share: max > 0 ? r.sum / max : 0,
    top: max > 0 && r.sum === max,
  }));
}

export interface PointsLayout {
  rowH: number;
  gap: number;
  fontPx: number;
  dot: number;
  labelW: number;
  trackX: number;
  trackW: number;
  valueX: number;
  /** Footer note ("avg. 8 left unspent") or null. */
  note: string | null;
  rows: Array<PointsRow & { y: number; label: string }>;
}

const regular = () => textStyleOf({}, "geo");

/** Cut `text` at the end so it fits `w`. */
export function fitText(text: string, w: number, px: number): string {
  const st = regular();
  if (measure(text, px, st) <= w) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (hi - lo > 1) {
    const k = (lo + hi) >> 1;
    if (measure(chars.slice(0, k).join("").trimEnd() + ELLIPSIS, px, st) <= w) lo = k;
    else hi = k;
  }
  return lo === 0 ? "" : chars.slice(0, lo).join("").trimEnd() + ELLIPSIS;
}

export function layoutPoints(def: PointsDef, results: PointsResults | null, env: Pick<CardEnv, "x" | "y" | "w" | "h">): PointsLayout {
  const list = pointsRows(def, results);
  const note = results && !def.mustSpendAll && results.respondents > 0 && results.unspentAvg > 0 ? `avg. ${formatPoints(results.unspentAvg)} left unspent` : null;
  const noteH = note ? 18 : 0;
  const avail = Math.max(0, env.h - noteH);
  const count = Math.max(1, list.length);
  const rowH = Math.max(4, Math.min(POINTS_ROW_MAX, (avail - GAP * (count - 1)) / count));
  const fontPx = Math.max(FONT_MIN, Math.min(14, rowH * 0.5));
  const dot = Math.min(10, rowH * 0.4);
  const valueW = 44;
  const labelW = Math.min(160, env.w * 0.38);
  const trackX = env.x + dot + 8 + labelW + 8;
  const trackW = Math.max(0, env.x + env.w - valueW - 8 - trackX);
  return {
    rowH, gap: GAP, fontPx, dot, labelW, trackX, trackW,
    valueX: env.x + env.w,
    note,
    rows: list.map((r, i) => ({ ...r, y: env.y + i * (rowH + GAP), label: fitText(r.text, labelW, fontPx) })),
  };
}

/** Rows are laid out per (results object, def, box); the store hands out the same objects until the next write. */
const cache = new WeakMap<object, { def: PointsDef; key: string; l: PointsLayout }>();
function cached(def: PointsDef, results: PointsResults | null, env: CardEnv): PointsLayout {
  const key = `${env.x}|${env.y}|${env.w}|${env.h}`;
  const holder = (results ?? def) as object;
  const hit = cache.get(holder);
  if (hit && hit.def === def && hit.key === key) return hit.l;
  const l = layoutPoints(def, results, env);
  cache.set(holder, { def, key, l });
  return l;
}

export const pointsCard: KindCanvasUI<PointsDef, PointsResults> = {
  kind: "points",
  drawCard(ctx, def, results, env) {
    const l = cached(def, results, env);
    ctx.textBaseline = "middle";
    for (const r of l.rows) {
      const cy = r.y + l.rowH / 2;
      ctx.fillStyle = PALETTE[r.color].solid;
      ctx.beginPath();
      ctx.arc(env.x + l.dot / 2, cy, l.dot / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = env.font(l.fontPx);
      ctx.fillStyle = env.ink;
      ctx.textAlign = "left";
      ctx.fillText(r.label, env.x + l.dot + 8, cy);
      const barH = Math.max(2, l.rowH * 0.45);
      ctx.fillStyle = PALETTE.grey.semi;
      ctx.fillRect(l.trackX, cy - barH / 2, l.trackW, barH);
      if (r.share > 0) {
        ctx.fillStyle = PALETTE[r.color].solid;
        ctx.fillRect(l.trackX, cy - barH / 2, l.trackW * r.share, barH);
      }
      if (r.value !== null) {
        ctx.font = env.font(l.fontPx, r.top);
        ctx.fillStyle = env.ink;
        ctx.textAlign = "right";
        ctx.fillText(r.value, l.valueX, cy);
      }
    }
    if (l.note) {
      ctx.font = env.font(Math.max(FONT_MIN, l.fontPx - 2));
      ctx.fillStyle = env.muted;
      ctx.textAlign = "left";
      ctx.fillText(l.note, env.x, env.y + env.h - 8);
    }
  },
  cardSvg(def, results, env) {
    const l = cached(def, results, env);
    let out = "";
    for (const r of l.rows) {
      const cy = r.y + l.rowH / 2;
      const barH = Math.max(2, l.rowH * 0.45);
      const solid = esc(PALETTE[r.color].solid);
      out += `<circle cx="${n(env.x + l.dot / 2)}" cy="${n(cy)}" r="${n(l.dot / 2)}" fill="${solid}"/>`;
      out += `<text x="${n(env.x + l.dot + 8)}" y="${n(cy)}" font-size="${n(l.fontPx)}" fill="${esc(env.ink)}" dominant-baseline="central">${esc(r.label)}</text>`;
      out += `<rect x="${n(l.trackX)}" y="${n(cy - barH / 2)}" width="${n(l.trackW)}" height="${n(barH)}" fill="${esc(PALETTE.grey.semi)}"/>`;
      if (r.share > 0) out += `<rect x="${n(l.trackX)}" y="${n(cy - barH / 2)}" width="${n(l.trackW * r.share)}" height="${n(barH)}" fill="${solid}"/>`;
      if (r.value !== null) {
        out += `<text x="${n(l.valueX)}" y="${n(cy)}" font-size="${n(l.fontPx)}"${r.top ? ' font-weight="700"' : ""} fill="${esc(env.ink)}" text-anchor="end" dominant-baseline="central">${esc(r.value)}</text>`;
      }
    }
    if (l.note) {
      out += `<text x="${n(env.x)}" y="${n(env.y + env.h - 8)}" font-size="${n(Math.max(FONT_MIN, l.fontPx - 2))}" fill="${esc(env.muted)}" dominant-baseline="central">${esc(l.note)}</text>`;
    }
    return out;
  },
  summary(def, results) {
    if (!results || results.respondents === 0) return "No answers yet";
    const top = rankPoints(def, results)[0];
    return top ? `Top: ${cleanText(top.text, MAX_POINTS_ITEM_TEXT)} (${formatPoints(top.avg)} avg)` : "No answers yet";
  },
};
