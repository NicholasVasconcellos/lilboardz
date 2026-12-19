/**
 * Scales card body (plan 05, 3.2): per statement a distribution histogram and an average
 * marker, then one axis row with tick labels and the end labels. Theme tokens only.
 * `scaleCardLayout` is pure; canvas and SVG both paint its primitives.
 */
import {
  SCALE_COLORS, isSingleRating, scaleFace, statementResult,
  type ScaleDef, type ScaleResults,
} from "@open-board/schema/engage";
import { esc } from "../../../app/engine/esc";
import { measure } from "../../../app/engine/text";
import { ACTIVE_THEME, PALETTE } from "../../../app/engine/theme";
import type { CardEnv, KindCanvasUI } from "../types";

const ELLIPSIS = "…";
const GAP = 4;
const BAR_MAX = 28;
const AXIS_H = 40;
const ROW_MIN = 36;
const MARKER = 8;

export interface ScaleBar { x: number; y: number; w: number; h: number; color: string; count: number }
export interface ScaleText { x: number; y: number; text: string; px: number; bold?: boolean; muted?: boolean; align: "left" | "right" | "center" }
export interface ScaleLayout {
  bars: ScaleBar[];
  baselines: Array<{ x: number; y: number; w: number }>;
  markers: Array<{ x: number; y: number }>;
  texts: ScaleText[];
}

/** Text cut with an ellipsis to fit `w` at `px`. */
function fit(text: string, px: number, w: number): string {
  if (w <= 0) return "";
  if (measure(text, px) <= w) return text;
  let chars = [...text];
  while (chars.length && measure(chars.join("") + ELLIPSIS, px) > w) chars = chars.slice(0, -1);
  return chars.length ? chars.join("").trimEnd() + ELLIPSIS : "";
}

const avgText = (n: number) => (Math.round(n * 100) / 100).toString();

export function scaleCardLayout(def: ScaleDef, results: ScaleResults | null, box: { x: number; y: number; w: number; h: number }): ScaleLayout {
  const out: ScaleLayout = { bars: [], baselines: [], markers: [], texts: [] };
  const S = def.statements.length;
  const steps = def.steps;
  const single = isSingleRating(def);
  const rowsH = Math.max(0, box.h - AXIS_H);
  const rowH = Math.max(ROW_MIN, Math.min(96, rowsH / S));
  const textPx = Math.max(10, Math.min(14, rowH * 0.25));
  // single rating: big average at the right, histogram to its left
  const sideW = single ? Math.min(90, box.w * 0.25) : 0;
  const chartW = Math.max(0, box.w - sideW);
  const barW = Math.max(1, (chartW - GAP * (steps - 1)) / steps);
  const center = (v: number) => box.x + (v - 1) * (barW + GAP) + barW / 2;
  // Rows that fit above the axis; in a very short box, one row without the axis (or nothing).
  const fits = (h: number) => Math.floor((h + 0.5) / rowH);
  let rows = Math.min(S, fits(rowsH));
  const axis = rows > 0;
  if (!axis) rows = Math.min(1, fits(box.h));

  def.statements.forEach((s, i) => {
    const r = statementResult(results, s.id);
    if (i >= rows) return; // no room
    const top = box.y + i * rowH;
    const color = PALETTE[SCALE_COLORS[i % SCALE_COLORS.length]!].solid;
    const lineY = top + textPx * 0.6;
    const base = top + rowH - 6;
    const barTop = Math.max(lineY + textPx * 0.8, base - BAR_MAX);
    const maxBar = Math.max(2, base - barTop);
    // line 1: statement text and numbers
    let right = "";
    if (r && r.n > 0 && !single) right = `avg ${avgText(r.avg!)} · ${r.n} ${r.n === 1 ? "answer" : "answers"}`;
    const rightW = right ? measure(right, textPx) + 8 : 0;
    if (!single) {
      out.texts.push({ x: box.x, y: lineY, text: fit(s.text, textPx, box.w - rightW), px: textPx, align: "left" });
      if (right) out.texts.push({ x: box.x + box.w, y: lineY, text: fit(right, textPx, box.w * 0.6), px: textPx, align: "right", muted: true });
    } else if (r && r.n > 0) {
      const big = Math.min(28, rowH * 0.5);
      out.texts.push({ x: box.x + box.w, y: (top + base) / 2, text: avgText(r.avg!), px: big, bold: true, align: "right" });
      out.texts.push({ x: box.x + box.w, y: (top + base) / 2 + big * 0.8, text: `${r.n} ${r.n === 1 ? "answer" : "answers"}`, px: 11, align: "right", muted: true });
    }
    out.baselines.push({ x: box.x, y: base, w: chartW });
    const maxCount = Math.max(1, ...(r?.counts ?? [0]));
    for (let v = 1; v <= steps; v++) {
      const c = r?.counts[v - 1] ?? 0;
      let h = (maxBar * c) / maxCount;
      if (c > 0) h = Math.max(2, h);
      out.bars.push({ x: box.x + (v - 1) * (barW + GAP), y: base - h, w: barW, h, color, count: c });
    }
    if (r && r.n > 0 && r.avg !== null) {
      const t = steps > 1 ? (r.avg - 1) / (steps - 1) : 0;
      out.markers.push({ x: center(1) + (center(steps) - center(1)) * t, y: base });
    }
  });

  // axis row
  const axisY = box.y + rows * rowH + 12;
  if (axis && axisY + 8 <= box.y + box.h + 0.5) {
    for (let v = 1; v <= steps; v++) {
      let t = "";
      if (def.style === "faces") t = scaleFace(steps, v)?.emoji ?? String(v);
      else if (def.style === "stars") t = v === 1 || v === steps ? `${v}★` : "";
      else t = String(v);
      if (t) out.texts.push({ x: center(v), y: axisY, text: t, px: 11, align: "center", muted: def.style !== "faces" });
    }
    const labY = axisY + 18;
    if (labY <= box.y + box.h + 0.5) {
      const half = chartW / 2 - 4;
      if (def.minLabel) out.texts.push({ x: box.x, y: labY, text: fit(def.minLabel, 11, half), px: 11, align: "left", muted: true });
      if (def.maxLabel) out.texts.push({ x: box.x + chartW, y: labY, text: fit(def.maxLabel, 11, half), px: 11, align: "right", muted: true });
    }
  }
  return out;
}

/** Layout per (def, results) object pair and box; the store hands out the same objects until the next write. */
const NO_RESULTS = {};
const cache = new WeakMap<object, WeakMap<object, { key: string; layout: ScaleLayout }>>();
function layoutFor(def: ScaleDef, results: ScaleResults | null, env: CardEnv): ScaleLayout {
  const key = `${env.x},${env.y},${env.w},${env.h}|${PALETTE.blue.solid}|${ACTIVE_THEME.ui.panel}|${env.font(12)}`;
  let byResults = cache.get(def);
  if (!byResults) cache.set(def, (byResults = new WeakMap()));
  const hit = byResults.get(results ?? NO_RESULTS);
  if (hit?.key === key) return hit.layout;
  const layout = scaleCardLayout(def, results, env);
  byResults.set(results ?? NO_RESULTS, { key, layout });
  return layout;
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

export const scaleCard: KindCanvasUI<ScaleDef, ScaleResults> = {
  kind: "scale",
  drawCard(ctx, def, results, env) {
    const l = layoutFor(def, results, env);
    ctx.fillStyle = env.muted;
    for (const b of l.baselines) ctx.fillRect(b.x, b.y, b.w, 1);
    for (const b of l.bars) {
      if (b.h <= 0) continue;
      ctx.fillStyle = b.color;
      // Rounded like the SVG export (rx=2).
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(2, b.w / 2, b.h / 2));
      ctx.fill();
    }
    for (const m of l.markers) {
      ctx.beginPath();
      ctx.moveTo(m.x, m.y - MARKER / 2 - 1);
      ctx.lineTo(m.x + MARKER / 2 + 1, m.y);
      ctx.lineTo(m.x, m.y + MARKER / 2 + 1);
      ctx.lineTo(m.x - MARKER / 2 - 1, m.y);
      ctx.closePath();
      ctx.fillStyle = ACTIVE_THEME.ui.panel;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(m.x, m.y - MARKER / 2);
      ctx.lineTo(m.x + MARKER / 2, m.y);
      ctx.lineTo(m.x, m.y + MARKER / 2);
      ctx.lineTo(m.x - MARKER / 2, m.y);
      ctx.closePath();
      ctx.fillStyle = env.ink;
      ctx.fill();
    }
    ctx.textBaseline = "middle";
    for (const t of l.texts) {
      ctx.font = env.font(t.px, t.bold);
      ctx.fillStyle = t.muted ? env.muted : env.ink;
      ctx.textAlign = t.align;
      ctx.fillText(t.text, t.x, t.y);
    }
  },
  cardSvg(def, results, env) {
    const l = layoutFor(def, results, env);
    let out = "";
    for (const b of l.baselines) out += `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="1" fill="${esc(env.muted)}"/>`;
    for (const b of l.bars) {
      if (b.h > 0) out += `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" rx="2" fill="${esc(b.color)}"/>`;
    }
    for (const m of l.markers) {
      const d = MARKER / 2;
      out += `<path d="M${n(m.x)} ${n(m.y - d)}L${n(m.x + d)} ${n(m.y)}L${n(m.x)} ${n(m.y + d)}L${n(m.x - d)} ${n(m.y)}Z" fill="${esc(env.ink)}" stroke="${esc(ACTIVE_THEME.ui.panel)}" stroke-width="1.5"/>`;
    }
    for (const t of l.texts) {
      const anchor = t.align === "left" ? "start" : t.align === "right" ? "end" : "middle";
      out += `<text x="${n(t.x)}" y="${n(t.y)}" font-size="${n(t.px)}"${t.bold ? ' font-weight="700"' : ""} fill="${esc(t.muted ? env.muted : env.ink)}" text-anchor="${anchor}" dominant-baseline="central">${esc(t.text)}</text>`;
    }
    return out;
  },
  summary(def, results) {
    if (!results || !results.respondents) return "No answers yet";
    return def.statements
      .map((s) => `${s.text || def.title}: avg ${statementResult(results, s.id)?.avg ?? "-"}`)
      .join(", ");
  },
};
