import getStroke from "perfect-freehand";
import type { ShapeOf, ShapeRecord } from "@open-board/schema";
import type { Box, Vec } from "./camera";
import { polylineMid } from "./arrows";
import { boxCenter } from "./geom";
import { frameLabelBox, FRAME_LABEL_PX, textLayoutFor, TEXT_PAD, type ShapeGeom } from "./shapes";
import { fitText, layoutText, type TextLayout } from "./text";
import { iconColor, iconImage } from "./iconImages";
import {
  DRAW_SIZE, FONT_SIZE, FRAME_BG, FRAME_BORDER, FRAME_LABEL, GEO_PADDING, PALETTE, STICKY_FONT,
  STICKY_PADDING, STROKE_WIDTH, font,
} from "./theme";

export interface RenderEnv {
  zoom: number;
  geom: (s: ShapeRecord) => ShapeGeom;
  /** Shape whose text is being edited in the DOM overlay (skip its text). */
  editingId?: string | null;
  /** Shapes drawn faded (eraser preview). */
  faded?: ReadonlySet<string>;
}

// ---------- shared layout helpers (also used by SVG export and the text editor) ----------
export function stickyLayout(s: ShapeOf<"sticky">): TextLayout {
  return fitText(
    s.props.text,
    STICKY_FONT[s.props.size],
    Math.max(1, s.props.w - STICKY_PADDING * 2),
    Math.max(1, s.props.h - STICKY_PADDING * 2),
  );
}

export function geoLayout(s: ShapeOf<"geo">): TextLayout {
  return layoutText(s.props.text, FONT_SIZE[s.props.size], Math.max(1, s.props.w - GEO_PADDING * 2));
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export const readableOn = (bg: string) => (luminance(bg) > 0.4 ? "#1d1f23" : "#ffffff");

export function geoColors(s: ShapeOf<"geo">) {
  const sw = PALETTE[s.props.color];
  const fill = s.props.fill === "solid" ? sw.solid : s.props.fill === "semi" ? sw.semi : s.props.fill === "white" ? "#ffffff" : null;
  const stroke = s.props.color === "white" ? "#c9c6bd" : sw.solid;
  const text = s.props.fill === "solid" ? readableOn(sw.solid) : s.props.color === "white" ? "#1d1f23" : "#1d1f23";
  return { fill, stroke, text };
}

export function dashArray(dash: string, w: number): number[] {
  if (dash === "dashed") return [w * 3, w * 2.5];
  if (dash === "dotted") return [0.01, w * 2.5];
  return [];
}

export function arrowHeadPoints(tip: Vec, from: Vec, w: number): [Vec, Vec, Vec] {
  const ang = Math.atan2(tip.y - from.y, tip.x - from.x);
  const size = Math.max(10, w * 4);
  const spread = Math.PI / 7;
  return [
    tip,
    { x: tip.x - size * Math.cos(ang - spread), y: tip.y - size * Math.sin(ang - spread) },
    { x: tip.x - size * Math.cos(ang + spread), y: tip.y - size * Math.sin(ang + spread) },
  ];
}

export function textX(align: string, x: number, w: number): { x: number; align: CanvasTextAlign } {
  if (align === "start") return { x, align: "left" };
  if (align === "end") return { x: x + w, align: "right" };
  return { x: x + w / 2, align: "center" };
}

// ---------- freehand ----------
const strokeCache = new WeakMap<object, { path: Path2D | null; outline: number[][] }>();
export function drawOutline(s: ShapeOf<"draw">): number[][] {
  let c = strokeCache.get(s);
  if (!c) {
    const pts = s.props.points;
    const hasPressure = pts.some((p) => p[2] !== 0.5);
    const outline = getStroke(pts as unknown as number[][], {
      size: DRAW_SIZE[s.props.size] * (s.props.isHighlighter ? 2.5 : 1),
      thinning: s.props.isHighlighter ? 0 : 0.5,
      smoothing: 0.5,
      streamline: 0.5,
      simulatePressure: !hasPressure,
      last: s.props.isComplete,
    });
    c = { path: null, outline };
    strokeCache.set(s, c);
  }
  return c.outline;
}
function drawPath(s: ShapeOf<"draw">): Path2D {
  drawOutline(s);
  const c = strokeCache.get(s)!;
  if (!c.path) {
    const p = new Path2D();
    const o = c.outline;
    if (o.length) {
      p.moveTo(o[0]![0]!, o[0]![1]!);
      for (let i = 1; i < o.length; i++) {
        const a = o[i]!;
        const b = o[(i + 1) % o.length]!;
        p.quadraticCurveTo(a[0]!, a[1]!, (a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2);
      }
      p.closePath();
    }
    c.path = p;
  }
  return c.path;
}

// ---------- drawing ----------
function withRotation(ctx: CanvasRenderingContext2D, box: Box, r: number) {
  if (!r) return;
  const c = boxCenter(box);
  ctx.translate(c.x, c.y);
  ctx.rotate(r);
  ctx.translate(-c.x, -c.y);
}

function drawLines(
  ctx: CanvasRenderingContext2D, l: TextLayout, box: Box, align: string, color: string, zoom: number, vCenter: boolean,
) {
  if (!l.lines.length) return;
  const top = vCenter ? box.y + (box.h - l.height) / 2 : box.y;
  if (l.fontSize * zoom < 4) {
    // Level of detail: grey bars instead of tiny glyphs.
    ctx.fillStyle = color;
    ctx.globalAlpha *= 0.25;
    l.lines.forEach((line, i) => {
      if (!line.trim()) return;
      const w = Math.min(box.w, line.length * l.fontSize * 0.5);
      const t = textX(align, box.x, box.w);
      const x = t.align === "center" ? t.x - w / 2 : t.align === "right" ? t.x - w : t.x;
      ctx.fillRect(x, top + i * l.lineHeight + l.lineHeight * 0.3, w, l.lineHeight * 0.4);
    });
    ctx.globalAlpha /= 0.25;
    return;
  }
  ctx.font = font(l.fontSize);
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  const t = textX(align, box.x, box.w);
  ctx.textAlign = t.align;
  l.lines.forEach((line, i) => ctx.fillText(line, t.x, top + i * l.lineHeight + l.lineHeight / 2));
}

export function traceGeo(ctx: CanvasRenderingContext2D | Path2D, s: ShapeOf<"geo">) {
  const { x, y } = s;
  const { w, h } = s.props;
  switch (s.props.geo) {
    case "ellipse":
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case "triangle":
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      break;
    case "diamond":
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w, y + h / 2);
      ctx.lineTo(x + w / 2, y + h);
      ctx.lineTo(x, y + h / 2);
      ctx.closePath();
      break;
    case "rounded":
      ctx.roundRect(x, y, w, h, Math.min(24, w * 0.2, h * 0.2));
      break;
    default:
      ctx.rect(x, y, w, h);
  }
}

export function drawShape(ctx: CanvasRenderingContext2D, s: ShapeRecord, env: RenderEnv) {
  const g = env.geom(s);
  ctx.save();
  ctx.globalAlpha = s.opacity * (env.faded?.has(s.id) ? 0.3 : 1);
  withRotation(ctx, g.box, g.rotation);
  const z = env.zoom;
  switch (s.type) {
    case "sticky": {
      const sw = PALETTE[s.props.color];
      const { x, y } = s;
      const { w, h } = s.props;
      if (z > 0.3) {
        ctx.fillStyle = "rgba(40, 32, 10, 0.10)";
        ctx.fillRect(x + 2, y + 5, w, h);
      }
      ctx.fillStyle = sw.note;
      ctx.fillRect(x, y, w, h);
      if (s.props.color === "white") {
        ctx.strokeStyle = "#d8d5cc";
        ctx.lineWidth = 1 / z;
        ctx.strokeRect(x, y, w, h);
      }
      if (env.editingId !== s.id && s.props.text && z * 200 > 24) {
        const inner = { x: x + STICKY_PADDING, y: y + STICKY_PADDING, w: w - STICKY_PADDING * 2, h: h - STICKY_PADDING * 2 };
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        drawLines(ctx, stickyLayout(s), inner, s.props.align, sw.noteText, z, true);
        ctx.restore();
      }
      break;
    }
    case "text": {
      if (env.editingId === s.id) break;
      const l = textLayoutFor(s);
      const b = g.box;
      drawLines(ctx, l, { x: b.x + TEXT_PAD, y: b.y + TEXT_PAD, w: b.w - TEXT_PAD * 2, h: b.h }, s.props.align, PALETTE[s.props.color].solid === "#ffffff" ? "#ffffff" : PALETTE[s.props.color].solid, z, false);
      break;
    }
    case "geo": {
      const c = geoColors(s);
      const sw = STROKE_WIDTH[s.props.size];
      ctx.beginPath();
      traceGeo(ctx, s);
      if (c.fill) {
        ctx.fillStyle = c.fill;
        ctx.fill();
      }
      ctx.lineWidth = sw;
      ctx.strokeStyle = c.stroke;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (s.props.dash !== "solid" && z > 0.25) ctx.setLineDash(dashArray(s.props.dash, sw));
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.props.text && env.editingId !== s.id) {
        const inner = { x: s.x + GEO_PADDING, y: s.y + GEO_PADDING, w: s.props.w - GEO_PADDING * 2, h: s.props.h - GEO_PADDING * 2 };
        drawLines(ctx, geoLayout(s), inner, s.props.align, c.text, z, true);
      }
      break;
    }
    case "arrow": {
      const route = g.path ?? g.outline;
      const a = route[0]!;
      const b = route[route.length - 1]!;
      const sw = STROKE_WIDTH[s.props.size];
      const color = PALETTE[s.props.color].solid;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = sw;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (s.props.dash !== "solid" && z > 0.25) ctx.setLineDash(dashArray(s.props.dash, sw));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      for (let i = 1; i < route.length; i++) ctx.lineTo(route[i]!.x, route[i]!.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const head = (tip: Vec, from: Vec, kind: string) => {
        if (kind === "arrow") {
          const [p0, p1, p2] = arrowHeadPoints(tip, from, sw);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p0.x, p0.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (kind === "dot") {
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, Math.max(4, sw * 1.5), 0, Math.PI * 2);
          ctx.fill();
        }
      };
      head(b, route[route.length - 2]!, s.props.arrowheadEnd);
      head(a, route[1]!, s.props.arrowheadStart);
      if (s.props.text && env.editingId !== s.id) {
        const l = layoutText(s.props.text, FONT_SIZE[s.props.size], 240);
        const m = polylineMid(route);
        const box = { x: m.x - l.width / 2, y: m.y - l.height / 2, w: l.width, h: l.height };
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(box.x - 4, box.y - 2, box.w + 8, box.h + 4);
        drawLines(ctx, l, box, "middle", color, z, false);
      }
      break;
    }
    case "draw": {
      const color = PALETTE[s.props.color].solid;
      ctx.translate(s.x, s.y);
      ctx.fillStyle = color;
      if (s.props.isHighlighter) ctx.globalAlpha *= 0.35;
      ctx.fill(drawPath(s));
      break;
    }
    case "icon": {
      const { x, y } = s;
      const { w, h } = s.props;
      const img = iconImage(s.props.svg, iconColor(s));
      if (img) ctx.drawImage(img, x, y, w, h);
      else {
        // Still decoding: a soft placeholder so the shape is visible and clickable.
        ctx.fillStyle = "rgba(29, 31, 35, 0.06)";
        ctx.fillRect(x, y, w, h);
      }
      break;
    }
    case "frame": {
      const { x, y } = s;
      const { w, h } = s.props;
      ctx.fillStyle = FRAME_BG;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = FRAME_BORDER;
      ctx.lineWidth = 1 / z;
      ctx.strokeRect(x, y, w, h);
      if (env.editingId !== s.id) {
        const lb = frameLabelBox(s, z);
        ctx.font = font(FRAME_LABEL_PX / z, 500);
        ctx.fillStyle = FRAME_LABEL;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.save();
        ctx.beginPath();
        ctx.rect(lb.x, lb.y, lb.w, lb.h);
        ctx.clip();
        ctx.fillText(s.props.name || "Frame", lb.x, lb.y + lb.h / 2);
        ctx.restore();
      }
      break;
    }
  }
  ctx.restore();
}

/** Draw a dot grid filling the viewport (screen space, snapped to device pixels). */
export function drawDotGrid(
  ctx: CanvasRenderingContext2D, cam: { x: number; y: number; z: number }, w: number, h: number, color: string, dpr = 1,
) {
  let step = 24;
  while (step * cam.z < 14) step *= 4;
  const s = step * cam.z;
  const ox = ((cam.x * cam.z) % s + s) % s;
  const oy = ((cam.y * cam.z) % s + s) % s;
  const size = Math.max(1, Math.round(Math.min(1.6, Math.max(1, cam.z * 1.2)) * dpr)) / dpr;
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let x = ox; x < w; x += s) {
    const sx = snap(x);
    for (let y = oy; y < h; y += s) ctx.rect(sx, snap(y), size, size);
  }
  ctx.fill();
}
