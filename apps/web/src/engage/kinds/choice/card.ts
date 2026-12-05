/**
 * Card body for multiple choice (plan 02, 3.3): one row per option (text, value, bar), or a
 * donut with a legend for single-choice questions on a wide card. The shared card frame
 * (label, pill, title, footer, hidden state) is drawn by engine/activityCard.ts.
 * Theme tokens only; board text is drawn with fillText or escaped SVG text.
 */
import { choiceDonut, choiceRows, type ChoiceDef, type ChoiceResults } from "@open-board/schema/engage";
import { esc } from "../../../app/engine/export";
import { measure } from "../../../app/engine/text";
import { textStyleOf, type TextStyle } from "../../../app/engine/textStyle";
import { COLOR_ORDER, PALETTE, type ColorName } from "../../../app/engine/theme";
import type { CardEnv, KindCanvasUI } from "../types";

export const ROW_MIN = 22;
export const ROW_MAX = 56;
/** Donut needs at least this body width (page px). */
export const DONUT_MIN_W = 320;
const GAP = 8;
const ELLIPSIS = "…";
const SLICE_COLORS = COLOR_ORDER.filter((c): c is ColorName => c !== "white" && c !== "black" && c !== "grey");
const regular = (): TextStyle => textStyleOf({}, "geo");
const bold = (): TextStyle => textStyleOf({ bold: true }, "geo");
const n = (v: number) => (Math.round(v * 100) / 100).toString();

export interface ChoiceRow {
  text: string;
  /** "" when there are no results (draft). */
  value: string;
  /** 0..1 of the top option. */
  share: number;
  /** Row top in page px. */
  y: number;
}
export interface ChoiceLayout {
  mode: "bars" | "donut";
  rowH: number;
  fontPx: number;
  barH: number;
  rows: ChoiceRow[];
  /** "+N more" when rows did not fit, else null. */
  more: string | null;
  moreY: number;
  /** Donut only: ring centre and radius, slice fractions (sum 1, or empty with no votes). */
  donut: { cx: number; cy: number; r: number; slices: number[] } | null;
  /** Bars: x of the value column's right edge; donut: legend left x. */
  textX: number;
  textW: number;
}

/** Cut `text` with an ellipsis so it fits `w` at `px`. */
export function fitText(text: string, w: number, px: number, st: TextStyle): string {
  if (w <= 0) return "";
  if (measure(text, px, st) <= w) return text;
  const chars = [...text];
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(chars.slice(0, mid).join("") + ELLIPSIS, px, st) <= w) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "" : chars.slice(0, lo).join("").trimEnd() + ELLIPSIS;
}

export const sliceColor = (i: number): string => PALETTE[SLICE_COLORS[i % SLICE_COLORS.length]!].solid;

/** Pure layout of the body box. Cached per (def, results, box) by the caller's results object. */
export function choiceLayout(def: ChoiceDef, results: ChoiceResults | null, box: { x: number; y: number; w: number; h: number }): ChoiceLayout {
  const data = choiceRows(def, results);
  const top = Math.max(1, ...data.map((r) => r.count));
  const value = (r: (typeof data)[number]) => (results ? (def.showAs === "percent" ? `${r.percent}%` : String(r.count)) : "");
  const count = data.length;
  const donut = choiceDonut(def) && box.w >= DONUT_MIN_W;
  if (donut) {
    const r = Math.max(0, Math.min(box.h, box.w * 0.4) / 2 - 4);
    const legendX = box.x + r * 2 + 24;
    const rowH = Math.max(18, Math.min(32, box.h / Math.max(1, count)));
    const fit = Math.max(1, Math.floor(box.h / rowH));
    const shown = fit >= count ? count : Math.max(0, fit - 1);
    const total = results?.votes ?? 0;
    return {
      mode: "donut",
      rowH,
      fontPx: Math.max(11, Math.min(16, rowH * 0.5)),
      barH: 0,
      rows: data.slice(0, shown).map((d, i) => ({ text: d.text, value: value(d), share: d.count / top, y: box.y + i * rowH })),
      more: shown < count ? `+${count - shown} more` : null,
      moreY: box.y + shown * rowH,
      donut: {
        cx: box.x + r + 4, cy: box.y + box.h / 2, r,
        slices: total > 0 ? data.map((d) => d.count / total) : [],
      },
      textX: legendX,
      textW: Math.max(0, box.x + box.w - legendX),
    };
  }
  const rowH = Math.max(ROW_MIN, Math.min(ROW_MAX, box.h / Math.max(1, count)));
  const fit = Math.max(1, Math.floor(box.h / rowH));
  const shown = fit >= count ? count : Math.max(0, fit - 1);
  return {
    mode: "bars",
    rowH,
    fontPx: Math.max(11, Math.min(18, rowH * 0.34)),
    barH: Math.max(4, Math.min(12, rowH * 0.2)),
    rows: data.slice(0, shown).map((d, i) => ({ text: d.text, value: value(d), share: results ? d.count / top : 0, y: box.y + i * rowH })),
    more: shown < count ? `+${count - shown} more` : null,
    moreY: box.y + shown * rowH,
    donut: null,
    textX: box.x + box.w,
    textW: box.w,
  };
}

const layoutCache = new WeakMap<object, { def: unknown; key: string; l: ChoiceLayout }>();
function layout(def: ChoiceDef, results: ChoiceResults | null, env: CardEnv): ChoiceLayout {
  const key = `${env.x}|${env.y}|${env.w}|${env.h}`;
  const holder = (results ?? def) as object;
  const hit = layoutCache.get(holder);
  if (hit && hit.def === def && hit.key === key) return hit.l;
  const l = choiceLayout(def, results, env);
  layoutCache.set(holder, { def, key, l });
  return l;
}

/** Row text and value, with the text cut to leave room for the value. */
function rowTexts(row: ChoiceRow, l: ChoiceLayout, maxW: number) {
  const vw = row.value ? measure(row.value, l.fontPx, bold()) + GAP : 0;
  return { text: fitText(row.text, maxW - vw, l.fontPx, regular()), valueW: vw };
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  return { x0: cx + r * Math.cos(a0), y0: cy + r * Math.sin(a0), x1: cx + r * Math.cos(a1), y1: cy + r * Math.sin(a1) };
}

export const choiceCard: KindCanvasUI<ChoiceDef, ChoiceResults> = {
  kind: "choice",
  drawCard(ctx, def, results, env) {
    const l = layout(def, results, env);
    ctx.textBaseline = "middle";
    if (l.mode === "donut" && l.donut) {
      const { cx, cy, r, slices } = l.donut;
      const ring = Math.max(4, r * 0.38);
      ctx.lineWidth = ring;
      if (!slices.length) {
        ctx.strokeStyle = env.muted;
        ctx.globalAlpha *= 0.25;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0, r - ring / 2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha /= 0.25;
      }
      let a = -Math.PI / 2;
      slices.forEach((f, i) => {
        if (f <= 0) return;
        ctx.strokeStyle = sliceColor(i);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0, r - ring / 2), a, a + f * Math.PI * 2);
        ctx.stroke();
        a += f * Math.PI * 2;
      });
      l.rows.forEach((row, i) => {
        const mid = row.y + l.rowH / 2;
        const sw = Math.min(12, l.fontPx * 0.8);
        ctx.fillStyle = sliceColor(i);
        ctx.fillRect(l.textX, mid - sw / 2, sw, sw);
        const t = rowTexts(row, l, l.textW - sw - GAP);
        ctx.font = env.font(l.fontPx);
        ctx.fillStyle = env.ink;
        ctx.textAlign = "left";
        ctx.fillText(t.text, l.textX + sw + GAP, mid);
        if (row.value) {
          ctx.font = env.font(l.fontPx, true);
          ctx.textAlign = "right";
          ctx.fillText(row.value, l.textX + l.textW, mid);
        }
      });
    } else {
      const x = env.x;
      l.rows.forEach((row) => {
        const textMid = row.y + (l.rowH - l.barH - 4) / 2;
        const t = rowTexts(row, l, env.w);
        ctx.font = env.font(l.fontPx);
        ctx.fillStyle = env.ink;
        ctx.textAlign = "left";
        ctx.fillText(t.text, x, textMid);
        if (row.value) {
          ctx.font = env.font(l.fontPx, true);
          ctx.textAlign = "right";
          ctx.fillText(row.value, x + env.w, textMid);
        }
        const by = row.y + l.rowH - l.barH - 4;
        ctx.fillStyle = env.muted;
        ctx.globalAlpha *= 0.25;
        ctx.fillRect(x, by, env.w, l.barH);
        ctx.globalAlpha /= 0.25;
        if (row.share > 0) {
          ctx.fillStyle = env.accent;
          ctx.fillRect(x, by, env.w * row.share, l.barH);
        }
      });
    }
    if (l.more) {
      ctx.font = env.font(Math.max(11, l.fontPx * 0.85));
      ctx.fillStyle = env.muted;
      ctx.textAlign = "left";
      ctx.fillText(l.more, l.mode === "donut" ? l.textX : env.x, l.moreY + Math.min(l.rowH, 20) / 2);
    }
  },
  cardSvg(def, results, env) {
    const l = layout(def, results, env);
    const txt = (s: string, x: number, y: number, px: number, fill: string, o: { bold?: boolean; end?: boolean } = {}) =>
      `<text x="${n(x)}" y="${n(y)}" font-size="${n(px)}"${o.bold ? ' font-weight="700"' : ""}${o.end ? ' text-anchor="end"' : ""} fill="${esc(fill)}" dominant-baseline="central">${esc(s)}</text>`;
    let out = "";
    if (l.mode === "donut" && l.donut) {
      const { cx, cy, r, slices } = l.donut;
      const ring = Math.max(4, r * 0.38);
      const rr = Math.max(0, r - ring / 2);
      if (!slices.length || slices.some((f) => f >= 0.9999)) {
        const i = slices.findIndex((f) => f >= 0.9999);
        out += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(rr)}" fill="none" stroke="${esc(i >= 0 ? sliceColor(i) : env.muted)}"${i >= 0 ? "" : ' stroke-opacity="0.25"'} stroke-width="${n(ring)}"/>`;
      } else {
        let a = -Math.PI / 2;
        slices.forEach((f, i) => {
          if (f <= 0) return;
          const b = a + f * Math.PI * 2;
          const p = arc(cx, cy, rr, a, b);
          out += `<path d="M${n(p.x0)} ${n(p.y0)}A${n(rr)} ${n(rr)} 0 ${f > 0.5 ? 1 : 0} 1 ${n(p.x1)} ${n(p.y1)}" fill="none" stroke="${esc(sliceColor(i))}" stroke-width="${n(ring)}"/>`;
          a = b;
        });
      }
      l.rows.forEach((row, i) => {
        const mid = row.y + l.rowH / 2;
        const sw = Math.min(12, l.fontPx * 0.8);
        const t = rowTexts(row, l, l.textW - sw - GAP);
        out += `<rect x="${n(l.textX)}" y="${n(mid - sw / 2)}" width="${n(sw)}" height="${n(sw)}" fill="${esc(sliceColor(i))}"/>`;
        out += txt(t.text, l.textX + sw + GAP, mid, l.fontPx, env.ink);
        if (row.value) out += txt(row.value, l.textX + l.textW, mid, l.fontPx, env.ink, { bold: true, end: true });
      });
    } else {
      l.rows.forEach((row) => {
        const textMid = row.y + (l.rowH - l.barH - 4) / 2;
        const t = rowTexts(row, l, env.w);
        out += txt(t.text, env.x, textMid, l.fontPx, env.ink);
        if (row.value) out += txt(row.value, env.x + env.w, textMid, l.fontPx, env.ink, { bold: true, end: true });
        const by = row.y + l.rowH - l.barH - 4;
        out += `<rect x="${n(env.x)}" y="${n(by)}" width="${n(env.w)}" height="${n(l.barH)}" fill="${esc(env.muted)}" fill-opacity="0.25"/>`;
        if (row.share > 0) out += `<rect x="${n(env.x)}" y="${n(by)}" width="${n(env.w * row.share)}" height="${n(l.barH)}" fill="${esc(env.accent)}"/>`;
      });
    }
    if (l.more) out += txt(l.more, l.mode === "donut" ? l.textX : env.x, l.moreY + Math.min(l.rowH, 20) / 2, Math.max(11, l.fontPx * 0.85), env.muted);
    return out;
  },
  summary(def, results) {
    if (!results) return `${def.options.length} options`;
    return choiceRows(def, results)
      .map((r) => `${r.text}: ${def.showAs === "percent" ? `${r.percent}%` : r.count}`)
      .join(", ");
  },
};
