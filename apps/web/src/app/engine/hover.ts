/**
 * Hover feedback for the object under the pointer, drawn on the overlay canvas
 * only (never in the scene or exports). Each theme picks its look through
 * `BoardTheme.hover` (ring, glow, shadow, fade); a theme without one gets a thin
 * selection-colour ring.
 */
import type { BoardTheme, ShadowToken } from "@open-board/schema";
import type { Vec } from "./camera";
import { EFFECT_MIN_ZOOM } from "./effects";

export const HOVER_RING_WIDTH = 1.5;
export const HOVER_RING_ALPHA = 0.5;
export const HOVER_FADE_MAX = 200;

export interface HoverPaint {
  ring: { color: string; width: number; alpha: number } | null;
  glow: { color: string; blur: number } | null;
  shadow: ShadowToken | null;
  fadeMs: number;
}

/** What to draw for a hovered shape. `node` = sticky or geo. Effects drop out when zoomed far out; fade drops under reduced motion. */
export function hoverPaint(theme: Pick<BoardTheme, "hover" | "canvasUi">, o: { node: boolean; zoom: number; motionOff: boolean }): HoverPaint {
  const h = theme.hover;
  const fallback = { color: theme.canvasUi.selection, width: HOVER_RING_WIDTH, alpha: HOVER_RING_ALPHA };
  const fx = o.node && o.zoom >= EFFECT_MIN_ZOOM;
  const glow = fx ? h?.glow ?? null : null;
  const shadow = fx ? h?.shadow ?? null : null;
  let ring = h?.ring === null ? null : h?.ring ? { ...h.ring, alpha: 1 } : fallback;
  if (!ring && !glow && !shadow) ring = fallback; // hover is never invisible
  const fadeMs = o.motionOff ? 0 : Math.min(HOVER_FADE_MAX, Math.max(0, h?.fadeMs ?? 0));
  return { ring, glow, shadow, fadeMs };
}

/** 0..1 fade progress. */
export function hoverAlpha(now: number, t0: number, fadeMs: number): number {
  if (fadeMs <= 0) return 1;
  return Math.min(1, Math.max(0, (now - t0) / fadeMs));
}

function trace(ctx: CanvasRenderingContext2D, pts: Vec[], closed: boolean) {
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (closed) ctx.closePath();
}

/**
 * Draw on the overlay. `pts` are screen px; ctx transform must be the overlay's (dpr only).
 * `scale` = camera zoom (page px → screen px); `dpr` for shadow units; `w`/`h` = overlay size in CSS px.
 */
export function drawHover(
  ctx: CanvasRenderingContext2D, pts: Vec[], closed: boolean, paint: HoverPaint,
  o: { alpha: number; scale: number; dpr: number; w: number; h: number },
): void {
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha = o.alpha;
  if (closed && (paint.shadow || paint.glow)) {
    ctx.save();
    // Paint outside the outline only, so the shape in the scene canvas is untouched.
    ctx.beginPath();
    ctx.rect(0, 0, o.w, o.h);
    trace(ctx, pts, true);
    ctx.clip("evenodd");
    // Canvas shadow units ignore the transform: scale page px by zoom and dpr.
    const k = o.scale * o.dpr;
    const layers: Array<{ color: string; blur: number; x: number; y: number }> = [];
    if (paint.shadow) layers.push(paint.shadow);
    if (paint.glow) layers.push({ ...paint.glow, x: 0, y: 0 });
    for (const l of layers) {
      ctx.beginPath();
      trace(ctx, pts, true);
      ctx.shadowColor = l.color;
      ctx.shadowBlur = l.blur * k;
      ctx.shadowOffsetX = l.x * k;
      ctx.shadowOffsetY = l.y * k;
      ctx.fillStyle = "#000";
      ctx.fill();
    }
    // A self-crossing outline leaves its overlap regions inside the evenodd clip: erase the
    // shape's nonzero interior so no glow/shadow shows there (a no-op for simple outlines).
    // Callers draw hover first among overlay content under the shape.
    ctx.beginPath();
    trace(ctx, pts, true);
    ctx.shadowColor = "transparent";
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    ctx.fill("nonzero");
    ctx.restore();
  }
  if (paint.ring) {
    ctx.beginPath();
    trace(ctx, pts, closed);
    ctx.lineWidth = paint.ring.width;
    ctx.strokeStyle = paint.ring.color;
    ctx.globalAlpha = o.alpha * paint.ring.alpha;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  ctx.restore();
}
