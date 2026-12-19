/**
 * 2x2 matrix card body (plan 07, 3.2): axes, quadrant labels, numbered markers at the
 * group averages and a numbered legend. Hover (board overlay), or a pin by key or tap, focuses one item and shows
 * its individual placements. Theme tokens only; board data drawn with fillText / escaped SVG.
 */
import {
  matrixQuadrant, matrixRows, matrixSummary, type MatrixDef, type MatrixItem, type MatrixItemResult, type MatrixResults,
} from "@open-board/schema/engage";
import { esc } from "../../../app/engine/export";
import { PALETTE } from "../../../app/engine/theme";
import type { CardEnv, KindCanvasUI } from "../types";
import { prefersReducedMotion, requestCardFrame } from "../frame";
import { fanOut, itemColor, readableOn, toPx, type Plot } from "./plot";
import { tweenMarkers } from "./tween";

export const MARKER_R = 13;
const DOT_R = 4;
const ROW_H = 18;
const GUTTER = 34; // left of the plot: rotated Y axis name and end labels
const X_LABELS = 34; // under the plot
const MIN_SIDE = 60;
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
/** SVG has no maxWidth: cut at about 6.5 px per glyph (12 px text) so legend columns don't overlap. */
const fitChars = (t: string, w: number) => {
  const max = Math.max(1, Math.floor(w / 6.5));
  const cps = [...t];
  return cps.length <= max ? t : cps.slice(0, Math.max(1, max - 1)).join("") + "…";
};
const fmt = (v: number) => (Math.round(v * 10) / 10).toString();

export interface LegendRow {
  item: MatrixItem;
  index: number;
  x: number;
  y: number;
  w: number;
}
export interface Marker {
  item: MatrixItem;
  index: number;
  r: MatrixItemResult;
  x: number;
  y: number;
}
export interface MatrixCardLayout {
  plot: Plot;
  rows: LegendRow[];
  /** Items not shown in the legend ("+3 more"). */
  more: number;
  moreAt: { x: number; y: number } | null;
  markers: Marker[];
}

/** Item color: the same fixed palette as the phones (plot.ts), not the board theme. */
const swatch = itemColor;

/** Pure layout for a body box. */
export function matrixCardLayout(def: MatrixDef, results: MatrixResults | null, env: Pick<CardEnv, "x" | "y" | "w" | "h">): MatrixCardLayout {
  const cols = env.w >= 480 ? 2 : 1;
  const wanted = Math.ceil(def.items.length / cols);
  // Legend gets what's left after a minimum plot; rows past it are cut with "+N more".
  const maxRows = Math.max(0, Math.floor((env.h - MIN_SIDE - X_LABELS - 8) / ROW_H));
  let shownRows = Math.min(wanted, maxRows);
  let shown = Math.min(def.items.length, shownRows * cols);
  let more = def.items.length - shown;
  if (more > 0 && shown > 0) {
    shown -= 1; // room for the "+N more" cell
    more += 1;
    shownRows = Math.ceil(shown / cols) || (more ? 1 : 0);
  }
  const legendH = (more > 0 ? Math.max(shownRows, Math.ceil((shown + 1) / cols)) : shownRows) * ROW_H;
  const side = Math.max(0, Math.min(env.w - GUTTER * 2, env.h - legendH - X_LABELS - 8));
  const plot: Plot = { x: env.x + GUTTER + (env.w - GUTTER * 2 - side) / 2, y: env.y, side };
  const legendY = env.y + side + X_LABELS + 8;
  const colW = env.w / cols;
  const rows: LegendRow[] = def.items.slice(0, shown).map((item, index) => ({
    item, index,
    x: env.x + (index % cols) * colW,
    y: legendY + Math.floor(index / cols) * ROW_H,
    w: colW,
  }));
  const moreAt = more > 0 ? { x: env.x + (shown % cols) * colW, y: legendY + Math.floor(shown / cols) * ROW_H } : null;
  const raw = matrixRows(def, results)
    .filter((row) => row.r)
    .map(({ item, index, r }) => ({ item, index, r: r!, ...toPx(plot, r!.x!, r!.y!) }));
  // Markers that would cover each other's number fan out (see fanOut: neighbours end up about two radii apart).
  const markers = fanOut(raw, plot, MARKER_R, MARKER_R);
  return { plot, rows, more, moreAt, markers };
}

/** Layout per (results, def, box): the store hands out the same objects until the next write. */
const cache = new WeakMap<object, { def: MatrixDef; key: string; l: MatrixCardLayout }>();
function layoutOf(def: MatrixDef, results: MatrixResults | null, env: CardEnv): MatrixCardLayout {
  const holder = (results ?? def) as object;
  const key = `${env.x},${env.y},${env.w},${env.h}`;
  const hit = cache.get(holder);
  if (hit && hit.def === def && hit.key === key) return hit.l;
  const l = matrixCardLayout(def, results, env);
  cache.set(holder, { def, key, l });
  return l;
}

function txt(ctx: CanvasRenderingContext2D, env: CardEnv, t: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign, maxW?: number, bold = false) {
  if (!t) return;
  ctx.font = env.font(px, bold);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  if (maxW !== undefined) ctx.fillText(t, x, y, Math.max(1, maxW));
  else ctx.fillText(t, x, y);
}

function marker(ctx: CanvasRenderingContext2D, env: CardEnv, m: { item: MatrixItem; index: number; x: number; y: number }, r = MARKER_R) {
  const fill = swatch(m.item.color);
  ctx.beginPath();
  ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.white.semi;
  ctx.stroke();
  txt(ctx, env, String(m.index + 1), m.x, m.y + 0.5, r <= 8 ? 9 : 12, readableOn(fill), "center", undefined, true);
}

function drawFrame(ctx: CanvasRenderingContext2D, def: MatrixDef, env: CardEnv, L: MatrixCardLayout) {
  const { plot: p } = L;
  if (p.side < 8) return;
  ctx.save();
  ctx.strokeStyle = env.muted;
  ctx.lineWidth = 1;
  ctx.strokeRect(p.x, p.y, p.side, p.side);
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(p.x + p.side / 2, p.y);
  ctx.lineTo(p.x + p.side / 2, p.y + p.side);
  ctx.moveTo(p.x, p.y + p.side / 2);
  ctx.lineTo(p.x + p.side, p.y + p.side / 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Quadrant labels, 55% ink, clipped to their quadrant.
  const half = p.side / 2;
  const q: Array<[string, number, number, CanvasTextAlign]> = [
    [def.quadrants.tl, p.x + 6, p.y + 10, "left"],
    [def.quadrants.tr, p.x + p.side - 6, p.y + 10, "right"],
    [def.quadrants.bl, p.x + 6, p.y + p.side - 10, "left"],
    [def.quadrants.br, p.x + p.side - 6, p.y + p.side - 10, "right"],
  ];
  ctx.globalAlpha *= 0.55;
  for (const [t, x, y, a] of q) txt(ctx, env, t, x, y, 12, env.ink, a, half - 12);
  ctx.globalAlpha /= 0.55;
  // X axis: low / high under the ends, name centered.
  const by = p.y + p.side + 10;
  txt(ctx, env, def.x.low, p.x, by, 11, env.muted, "left", half - 8);
  txt(ctx, env, def.x.high, p.x + p.side, by, 11, env.muted, "right", half - 8);
  txt(ctx, env, def.x.name, p.x + half, by + 15, 12, env.ink, "center", p.side, true);
  // Y axis, rotated: name centered, low at the bottom, high at the top.
  ctx.save();
  ctx.translate(p.x - 22, p.y + half);
  ctx.rotate(-Math.PI / 2);
  txt(ctx, env, def.y.name, 0, -4, 12, env.ink, "center", p.side, true);
  ctx.restore();
  ctx.save();
  ctx.translate(p.x - 8, p.y + p.side);
  ctx.rotate(-Math.PI / 2);
  txt(ctx, env, def.y.low, 0, 0, 11, env.muted, "left", half - 8);
  txt(ctx, env, def.y.high, p.side, 0, 11, env.muted, "right", half - 8);
  ctx.restore();
  ctx.restore();
}

function drawLegend(ctx: CanvasRenderingContext2D, env: CardEnv, L: MatrixCardLayout) {
  for (const row of L.rows) {
    marker(ctx, env, { item: row.item, index: row.index, x: row.x + 8, y: row.y + ROW_H / 2 }, 7);
    txt(ctx, env, row.item.text, row.x + 20, row.y + ROW_H / 2, 12, env.ink, "left", row.w - 26);
  }
  if (L.moreAt) txt(ctx, env, `+${L.more} more`, L.moreAt.x + 4, L.moreAt.y + ROW_H / 2, 12, env.muted, "left");
}

/** Item under a point: a marker (within its radius) or a legend row. */
export function matrixCardHit(L: MatrixCardLayout, pt: { x: number; y: number }): number | null {
  for (let i = L.markers.length - 1; i >= 0; i--) {
    const m = L.markers[i]!;
    if (Math.hypot(m.x - pt.x, m.y - pt.y) <= MARKER_R) return m.index;
  }
  for (const r of L.rows) if (pt.x >= r.x && pt.x < r.x + r.w && pt.y >= r.y && pt.y < r.y + ROW_H) return r.index;
  return null;
}

/** Tooltip text for a focused item: "3. Dark mode · Effort 62 · Impact 80 · 12 answers". */
export function matrixTooltip(def: MatrixDef, index: number, r: MatrixItemResult | null): string {
  const item = def.items[index]!;
  if (!r || r.x === null || r.y === null) return `${index + 1}. ${item.text} · no answers`;
  const shown = r.dots?.length ?? 0;
  const more = r.dots && r.n > shown ? ` · showing ${shown}` : "";
  return `${index + 1}. ${item.text} · ${def.x.name} ${fmt(r.x)} · ${def.y.name} ${fmt(r.y)} · ${r.n === 1 ? "1 answer" : `${r.n} answers`}${more}`;
}

function tooltip(ctx: CanvasRenderingContext2D, env: CardEnv, t: string, at: { x: number; y: number }) {
  ctx.font = env.font(12);
  const w = Math.min(env.w, ctx.measureText(t).width + 16);
  const h = 24;
  const x = Math.min(env.x + env.w - w, Math.max(env.x, at.x + 12));
  const y = at.y + 16 + h > env.y + env.h ? at.y - 16 - h : at.y + 16;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fillStyle = env.ink;
  ctx.fill();
  txt(ctx, env, t, x + 8, y + h / 2, 12, PALETTE.white.semi, "left", w - 16);
}

/**
 * One item focused (hover or pin): other markers dimmed, its individual placements as
 * small dots, tooltip. `point` is the pointer (hover) or null (pinned: the tooltip sits
 * at the item's marker, else at its legend row).
 */
function drawFocus(
  ctx: CanvasRenderingContext2D, def: MatrixDef, results: MatrixResults, env: CardEnv,
  L: MatrixCardLayout, focus: number, point: { x: number; y: number } | null,
): boolean {
  const item = def.items[focus];
  if (!item || L.plot.side < 8) return false;
  const r = results.items.find((i) => i.id === item.id) ?? null;
  const p = L.plot;
  const m = L.markers.find((x) => x.index === focus);
  const row = L.rows.find((x) => x.index === focus);
  const at = point ?? (m ? { x: m.x, y: m.y } : row ? { x: row.x + 8, y: row.y + ROW_H / 2 } : { x: p.x + p.side / 2, y: p.y + p.side / 2 });
  ctx.save();
  // Dim everything else on the plot (35% left visible), then draw the focus on top.
  ctx.fillStyle = PALETTE.white.semi;
  ctx.globalAlpha = 0.65;
  ctx.fillRect(p.x - MARKER_R, p.y - MARKER_R, p.side + MARKER_R * 2, p.side + MARKER_R * 2);
  ctx.globalAlpha = 1;
  let label = matrixTooltip(def, focus, r);
  if (r?.dots?.length) {
    ctx.fillStyle = swatch(item.color);
    ctx.globalAlpha = 0.7;
    for (const d of r.dots) {
      const c = toPx(p, d[0], d[1]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, DOT_R, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Named activity: a hovered dot shows its person.
    if (results.who && point) {
      const hit = r.dots.find((d) => d.length === 3 && Math.hypot(toPx(p, d[0], d[1]).x - point.x, toPx(p, d[0], d[1]).y - point.y) <= DOT_R + 1);
      if (hit && hit.length === 3 && results.who[hit[2]]) label = `${results.who[hit[2]]} · ${def.x.name} ${hit[0]} · ${def.y.name} ${hit[1]}`;
    }
  }
  if (m) marker(ctx, env, m);
  tooltip(ctx, env, label, at);
  ctx.restore();
  return true;
}

export const matrixCard: KindCanvasUI<MatrixDef, MatrixResults> = {
  kind: "matrix",
  drawCard(ctx, def, results, env) {
    const L = layoutOf(def, results, env);
    drawFrame(ctx, def, env, L);
    // Markers glide to new averages (live canvas only; no tween with reduced motion).
    const animate = env.animate === true && !prefersReducedMotion();
    const t = tweenMarkers(env.id, L.markers, L.plot, typeof performance !== "undefined" ? performance.now() : 0, animate);
    for (const m of t.markers) marker(ctx, env, m);
    if (t.active) requestCardFrame();
    drawLegend(ctx, env, L);
  },
  drawHover(ctx, def, results, env, point) {
    const L = layoutOf(def, results, env);
    const focus = matrixCardHit(L, point);
    if (focus === null) return false;
    return drawFocus(ctx, def, results, env, L, focus, point);
  },
  pin: {
    count: (def) => Math.min(def.items.length, 10),
    at: (def, results, env, point) => matrixCardHit(layoutOf(def, results, env), point),
    draw: (ctx, def, results, env, index) => drawFocus(ctx, def, results, env, layoutOf(def, results, env), index, null),
    label: (def, results, index) =>
      def.items[index] ? matrixTooltip(def, index, results.items.find((i) => i.id === def.items[index]!.id) ?? null) : "",
  },
  cardSvg(def, results, env) {
    const L = matrixCardLayout(def, results, env);
    const p = L.plot;
    if (p.side < 8) return "";
    const half = p.side / 2;
    const t = (s: string, x: number, y: number, px: number, color: string, anchor: string, extra = "") =>
      s ? `<text x="${n2(x)}" y="${n2(y)}" font-size="${px}" fill="${esc(color)}" text-anchor="${anchor}" dominant-baseline="central"${extra}>${esc(s)}</text>` : "";
    let out = `<rect x="${n2(p.x)}" y="${n2(p.y)}" width="${n2(p.side)}" height="${n2(p.side)}" fill="none" stroke="${esc(env.muted)}"/>`;
    out += `<path d="M${n2(p.x + half)} ${n2(p.y)}V${n2(p.y + p.side)}M${n2(p.x)} ${n2(p.y + half)}H${n2(p.x + p.side)}" stroke="${esc(env.muted)}" stroke-dasharray="4 4" fill="none"/>`;
    out += `<g fill-opacity="0.55">`
      + t(def.quadrants.tl, p.x + 6, p.y + 10, 12, env.ink, "start")
      + t(def.quadrants.tr, p.x + p.side - 6, p.y + 10, 12, env.ink, "end")
      + t(def.quadrants.bl, p.x + 6, p.y + p.side - 10, 12, env.ink, "start")
      + t(def.quadrants.br, p.x + p.side - 6, p.y + p.side - 10, 12, env.ink, "end")
      + `</g>`;
    const by = p.y + p.side + 10;
    out += t(def.x.low, p.x, by, 11, env.muted, "start") + t(def.x.high, p.x + p.side, by, 11, env.muted, "end");
    out += t(def.x.name, p.x + half, by + 15, 12, env.ink, "middle", ` font-weight="700"`);
    out += `<g transform="translate(${n2(p.x - 22)} ${n2(p.y + half)}) rotate(-90)">${t(def.y.name, 0, -4, 12, env.ink, "middle", ` font-weight="700"`)}</g>`;
    out += `<g transform="translate(${n2(p.x - 8)} ${n2(p.y + p.side)}) rotate(-90)">${t(def.y.low, 0, 0, 11, env.muted, "start")}${t(def.y.high, p.side, 0, 11, env.muted, "end")}</g>`;
    const dot = (m: { item: MatrixItem; index: number; x: number; y: number }, r: number) => {
      const fill = swatch(m.item.color);
      return `<circle cx="${n2(m.x)}" cy="${n2(m.y)}" r="${r}" fill="${esc(fill)}" stroke="${esc(PALETTE.white.semi)}" stroke-width="2"/>`
        + t(String(m.index + 1), m.x, m.y, r <= 8 ? 9 : 12, readableOn(fill), "middle", ` font-weight="700"`);
    };
    for (const m of L.markers) out += dot(m, MARKER_R);
    for (const row of L.rows) {
      out += dot({ item: row.item, index: row.index, x: row.x + 8, y: row.y + ROW_H / 2 }, 7);
      out += t(fitChars(row.item.text, row.w - 26), row.x + 20, row.y + ROW_H / 2, 12, env.ink, "start");
    }
    if (L.moreAt) out += t(`+${L.more} more`, L.moreAt.x + 4, L.moreAt.y + ROW_H / 2, 12, env.muted, "start");
    return out;
  },
  describe: (def, results, hidden) => matrixSummary(def, results, hidden),
  summary(def, results) {
    if (!results || results.respondents === 0) return "No answers yet";
    return matrixRows(def, results)
      .map(({ item, index, r }) => {
        if (!r) return `${index + 1} ${item.text}: no answers`;
        const q = def.quadrants[matrixQuadrant(r.x!, r.y!)];
        return `${index + 1} ${item.text}: ${q || `${fmt(r.x!)}, ${fmt(r.y!)}`}`;
      })
      .join("; ");
  },
};
