/**
 * Word cloud painter (plan 04, 4.5): canvas 2D and SVG from a deterministic layout.
 * No engine imports. Words are drawn with fillText / escaped SVG text, never as HTML.
 * Glyphs are shrunk when the real font is wider than the word's box, so text never leaves it.
 */
import { CLOUD_PAD, type CloudLayout } from "@open-board/schema/engage";
import type { Pose } from "./tween";

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PaintOpts {
  fontFamily: string;
  /** Resolved CSS colors, one per CLOUD_COLORS entry. */
  colors: readonly string[];
  ink: string;
  zoom: number;
  /** Width of `text` in px at 100 px bold (canvas: measureText). */
  measure100(text: string): number;
}

/** Below this on-screen font size, words are drawn as bars. */
export const LOD_PX = 4;

/** Uniform scale and offset of the virtual box centered in the area. */
export function fit(layout: CloudLayout, area: Area): { s: number; ox: number; oy: number } {
  const s = Math.min(area.w / layout.vw, area.h / layout.vh);
  return { s, ox: area.x + (area.w - layout.vw * s) / 2, oy: area.y + (area.h - layout.vh * s) / 2 };
}

/** Font px for a pose: its font scaled, shrunk to fit the box when the real glyphs are wider. */
export function fontPx(p: Pose, s: number, measure100: (t: string) => number): number {
  const px = p.font * s;
  const inner = (p.item.w - 2 * CLOUD_PAD) * s * (p.font / p.item.font);
  const real = (measure100(p.item.text) * px) / 100;
  return real > inner && real > 0 ? px * (inner / real) : px;
}

export function paintCloud(ctx: CanvasRenderingContext2D, layout: CloudLayout, poses: readonly Pose[], area: Area, o: PaintOpts): void {
  const { s, ox, oy } = fit(layout, area);
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  try {
    (ctx as { direction?: string }).direction = "ltr";
  } catch {
    /* older engines */
  }
  const base = ctx.globalAlpha;
  for (const p of poses) {
    const color = o.colors[p.item.color] ?? o.ink;
    const cx = ox + p.cx * s;
    const cy = oy + p.cy * s;
    if (p.font * s * o.zoom < LOD_PX) {
      const w = (p.item.w - 2 * CLOUD_PAD) * s * (p.font / p.item.font);
      const h = p.font * s * 0.7;
      ctx.globalAlpha = base * p.alpha * 0.25;
      ctx.fillStyle = color;
      ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
      continue;
    }
    const px = fontPx(p, s, o.measure100);
    ctx.globalAlpha = base * p.alpha;
    ctx.fillStyle = color;
    ctx.font = `700 ${px}px ${o.fontFamily}`;
    ctx.fillText(p.item.text, cx, cy);
  }
  ctx.globalAlpha = base;
  ctx.restore();
}

/** Characters XML 1.0 forbids (C0 controls except tab/LF/CR, lone surrogates, U+FFFE/FFFF). */
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** Escape text for an SVG/XML attribute or text node (same rules as the engine's export `esc`). */
export const escXml = (s: string) =>
  s.replace(XML_INVALID, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

const num = (v: number) => (Math.round(v * 100) / 100).toString();

/** SVG markup for the cloud. `esc` escapes text and attributes. */
export function cloudSvg(layout: CloudLayout, poses: readonly Pose[], area: Area, o: PaintOpts, esc: (s: string) => string = escXml): string {
  const { s, ox, oy } = fit(layout, area);
  let out = "";
  for (const p of poses) {
    const px = fontPx(p, s, o.measure100);
    const color = o.colors[p.item.color] ?? o.ink;
    out += `<text x="${num(ox + p.cx * s)}" y="${num(oy + p.cy * s)}" font-size="${num(px)}" font-weight="700" font-family="${esc(o.fontFamily)}" fill="${esc(color)}" text-anchor="middle" dominant-baseline="central" direction="ltr">${esc(p.item.text)}</text>`;
  }
  return out;
}
