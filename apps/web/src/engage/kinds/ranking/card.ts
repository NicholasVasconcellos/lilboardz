/**
 * Ranking card body on the board canvas and in SVG export (plan 06, 3.1): one row per
 * item with rank badge, text, score bar and average position. Theme colors from CardEnv.
 * Board text is drawn with fillText / escaped SVG text only.
 */
import { formatAvg, rankingView, rankLabel, type RankingDef, type RankingResults, type RankingView } from "@open-board/schema/engage";
import { esc } from "../../../app/engine/export";
import { measure } from "../../../app/engine/text";
import { textStyleOf, type TextStyle } from "../../../app/engine/textStyle";
import type { CardEnv, KindCanvasUI } from "../types";
import { rankPositions } from "./rankAnim";

export const RANK_CARD_COPY = { waiting: "Waiting for rankings", none: "No rankings", noneYet: "No rankings yet", hidden: "Results hidden" } as const;
const ELLIPSIS = "…";
const MSG_H = 24;
const regular = (): TextStyle => textStyleOf({}, "geo");
const bold = (): TextStyle => textStyleOf({ bold: true }, "geo");
const r2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** Cut `text` with an ellipsis so it fits `w` at `px`. */
export function fitLine(text: string, w: number, px: number, st: TextStyle = regular()): string {
  if (w <= 0) return "";
  if (measure(text, px, st) <= w) return text;
  const chars = [...text];
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(chars.slice(0, mid).join("").trimEnd() + ELLIPSIS, px, st) <= w) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "" : chars.slice(0, lo).join("").trimEnd() + ELLIPSIS;
}

interface RowLayout {
  id: string;
  y: number;
  /** Moving up right now (drawn last, on top). */
  up: boolean;
  badge: string;
  text: string;
  avg: string;
  share: number;
  highlight: boolean;
}
interface Layout {
  rowH: number;
  px: number;
  badgeR: number;
  textX: number;
  textW: number;
  avgRight: number;
  rows: RowLayout[];
  ranked: boolean;
  msg: string | null;
  msgY: number;
}

/** Layout per (results, def) pair and size; positions come from the tween. */
function layout(def: RankingDef, results: RankingResults | null, env: CardEnv, now: number): Layout {
  // Hidden (plan 3.1): definition order, bullets, no bars or numbers, and "Results hidden".
  const v: RankingView = rankingView(def, env.hidden ? null : results);
  const n = Math.max(1, v.rows.length);
  const msg = env.hidden ? RANK_CARD_COPY.hidden : v.ranked ? null : env.state === "open" ? RANK_CARD_COPY.waiting : env.state === "closed" ? RANK_CARD_COPY.none : null;
  const rowH = Math.max(1, Math.min(56, (env.h - (msg ? MSG_H : 0)) / n));
  const px = Math.max(12, Math.min(20, rowH * 0.36));
  const badgeR = Math.max(4, Math.min(14, rowH * 0.38));
  const narrow = env.w < 300;
  const avgW = v.ranked ? measure(narrow ? "0.0" : "avg 0.0", px, regular()) + 10 : 0;
  const textX = env.x + badgeR * 2 + 10;
  const textW = Math.max(0, env.x + env.w - avgW - textX);
  const order = v.rows.map((r) => r.id);
  // Exports and thumbnails (animate off) draw final positions and leave the live tween alone.
  const pos = v.ranked && env.id && env.animate ? rankPositions(env.id, order, now, true) : new Map(order.map((id, i) => [id, i]));
  const rows = v.rows.map((r, i): RowLayout => {
    const p = pos.get(r.id) ?? i;
    return {
      id: r.id,
      y: env.y + p * rowH,
      up: p > i + 1e-6,
      badge: v.ranked ? rankLabel(r) : "",
      text: fitLine(r.text, textW, px),
      avg: r.avg === null ? "" : narrow ? formatAvg(r.avg) : `avg ${formatAvg(r.avg)}`,
      share: v.ranked ? r.share : 0,
      highlight: v.ranked && env.state === "closed" && r.rank === 1,
    };
  });
  rows.sort((a, b) => Number(a.up) - Number(b.up));
  return { rowH, px, badgeR, textX, textW, avgRight: env.x + env.w, rows, ranked: v.ranked, msg, msgY: env.y + n * rowH + MSG_H / 2 };
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export const rankingCard: KindCanvasUI<RankingDef, RankingResults> = {
  kind: "ranking",
  drawsHidden: true,
  drawCard(ctx, def, results, env) {
    const L = layout(def, results, env, now());
    const alpha = ctx.globalAlpha;
    ctx.textBaseline = "middle";
    for (const r of L.rows) {
      const cy = r.y + L.rowH / 2;
      const textCy = L.ranked ? cy - 3 : cy;
      if (r.highlight) {
        ctx.fillStyle = env.accent;
        ctx.globalAlpha = alpha * 0.12;
        ctx.fillRect(env.x - 4, r.y, env.w + 8, L.rowH);
        ctx.globalAlpha = alpha;
      }
      const bx = env.x + L.badgeR + 1;
      if (L.ranked && r.badge) {
        ctx.beginPath();
        ctx.arc(bx, cy, L.badgeR, 0, Math.PI * 2);
        ctx.strokeStyle = env.ink;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = env.ink;
        ctx.font = env.font(Math.max(8, L.badgeR * (r.badge.length > 1 ? 0.85 : 1.05)), true);
        ctx.textAlign = "center";
        ctx.fillText(r.badge, bx, cy);
      } else {
        ctx.beginPath();
        ctx.arc(bx, cy, Math.max(2, L.badgeR * 0.25), 0, Math.PI * 2);
        ctx.fillStyle = env.muted;
        ctx.fill();
      }
      ctx.fillStyle = env.ink;
      ctx.font = env.font(L.px);
      ctx.textAlign = "left";
      ctx.fillText(r.text, L.textX, textCy);
      if (L.ranked) {
        const by = r.y + L.rowH - Math.max(4, L.rowH * 0.18);
        ctx.fillStyle = env.muted;
        ctx.globalAlpha = alpha * 0.25;
        ctx.fillRect(L.textX, by, L.textW, 4);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = env.accent;
        ctx.fillRect(L.textX, by, L.textW * r.share, 4);
        if (r.avg) {
          ctx.fillStyle = env.ink;
          ctx.textAlign = "right";
          ctx.fillText(r.avg, L.avgRight, textCy);
        }
      }
    }
    if (L.msg) {
      ctx.fillStyle = env.muted;
      ctx.font = env.font(13);
      ctx.textAlign = "center";
      ctx.fillText(L.msg, env.x + env.w / 2, L.msgY);
    }
  },
  cardSvg(def, results, env) {
    const L = layout(def, results, { ...env, animate: false }, 0);
    const font = (px: number, st: TextStyle) => `font-size="${r2(px)}" font-family="${esc(st.family)}" font-weight="${st.weight}"`;
    let out = "";
    for (const r of L.rows) {
      const cy = r.y + L.rowH / 2;
      const textCy = L.ranked ? cy - 3 : cy;
      const bx = env.x + L.badgeR + 1;
      if (r.highlight) out += `<rect x="${r2(env.x - 4)}" y="${r2(r.y)}" width="${r2(env.w + 8)}" height="${r2(L.rowH)}" fill="${esc(env.accent)}" fill-opacity="0.12"/>`;
      if (L.ranked && r.badge) {
        out += `<circle cx="${r2(bx)}" cy="${r2(cy)}" r="${r2(L.badgeR)}" fill="none" stroke="${esc(env.ink)}" stroke-width="1.5"/>`;
        out += `<text x="${r2(bx)}" y="${r2(cy)}" ${font(Math.max(8, L.badgeR * (r.badge.length > 1 ? 0.85 : 1.05)), bold())} fill="${esc(env.ink)}" text-anchor="middle" dominant-baseline="central">${esc(r.badge)}</text>`;
      } else {
        out += `<circle cx="${r2(bx)}" cy="${r2(cy)}" r="${r2(Math.max(2, L.badgeR * 0.25))}" fill="${esc(env.muted)}"/>`;
      }
      if (r.text) out += `<text x="${r2(L.textX)}" y="${r2(textCy)}" ${font(L.px, regular())} fill="${esc(env.ink)}" dominant-baseline="central">${esc(r.text)}</text>`;
      if (L.ranked) {
        const by = r.y + L.rowH - Math.max(4, L.rowH * 0.18);
        out += `<rect x="${r2(L.textX)}" y="${r2(by)}" width="${r2(L.textW)}" height="4" fill="${esc(env.muted)}" fill-opacity="0.25"/>`;
        out += `<rect x="${r2(L.textX)}" y="${r2(by)}" width="${r2(L.textW * r.share)}" height="4" fill="${esc(env.accent)}"/>`;
        if (r.avg) out += `<text x="${r2(L.avgRight)}" y="${r2(textCy)}" ${font(L.px, regular())} fill="${esc(env.ink)}" text-anchor="end" dominant-baseline="central">${esc(r.avg)}</text>`;
      }
    }
    if (L.msg) out += `<text x="${r2(env.x + env.w / 2)}" y="${r2(L.msgY)}" ${font(13, regular())} fill="${esc(env.muted)}" text-anchor="middle" dominant-baseline="central">${esc(L.msg)}</text>`;
    return out;
  },
  summary(def, results) {
    const v = rankingView(def, results);
    if (!v.ranked) return RANK_CARD_COPY.noneYet;
    return v.rows
      .filter((r) => r.rank !== null)
      .slice(0, 3)
      .map((r) => `${rankLabel(r)}. ${r.text}`)
      .join(", ");
  },
};
