import { embedSiteName, type ShapeOf } from "@open-board/schema";
import { FRAME_BG, FRAME_BORDER, INK, font } from "./theme";

/** Cards narrower than this (screen px) show no text. */
const MIN_TEXT_PX = 80;
const PAD = 12;

/** Cuts `text` with an ellipsis so it fits in `maxW` (ctx font already set). */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (maxW <= 0) return "";
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + "…").width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo ? text.slice(0, lo) + "…" : "";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draws the resting card for an embed. Text is board data: canvas fillText only. Loads nothing. */
export function drawEmbedCard(ctx: CanvasRenderingContext2D, s: ShapeOf<"embed">, zoom: number): void {
  const { x, y } = s;
  const { w, h, title, source } = s.props;
  const web = source.provider === "web";
  ctx.save();
  roundRect(ctx, x, y, w, h, Math.max(0, Math.min(12, w / 8, h / 8)));
  ctx.fillStyle = FRAME_BG;
  ctx.fill();
  ctx.strokeStyle = FRAME_BORDER;
  ctx.lineWidth = 1 / zoom;
  ctx.stroke();

  // Center glyph: play button for providers, globe for generic sites.
  const showText = w * zoom >= MIN_TEXT_PX;
  const cx = x + w / 2;
  const cy = y + (showText ? h * 0.42 : h / 2);
  const r = Math.min(w, h) * 0.14;
  if (r > 0) {
    ctx.globalAlpha = 0.85;
    if (web) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(r * 0.09, 1 / zoom);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx + r * 0.45, cy);
      ctx.ellipse(cx, cy, r * 0.45, r, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = FRAME_BG;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.32, cy - r * 0.45);
      ctx.lineTo(cx + r * 0.5, cy);
      ctx.lineTo(cx - r * 0.32, cy + r * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  if (showText) {
    const maxW = w - PAD * 2;
    ctx.fillStyle = INK;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = font(12, 400);
    ctx.globalAlpha = 0.7;
    const site = ellipsize(ctx, embedSiteName(source), maxW);
    if (site) ctx.fillText(site, x + PAD, y + h - PAD);
    ctx.globalAlpha = 1;
    ctx.font = font(14, 700);
    const t = ellipsize(ctx, title, maxW);
    if (t) ctx.fillText(t, x + PAD, y + h - PAD - 18);
  }
  ctx.restore();
}
