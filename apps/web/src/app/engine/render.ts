import getStroke from "perfect-freehand";
import type { ShapeOf, ShapeRecord } from "@open-board/schema";
import type { Box, Vec } from "./camera";
import { polylineMid } from "./arrows";
import { boxCenter } from "./geom";
import { frameLabelBox, FRAME_LABEL_PX, geoPoints, textLayoutFor, TEXT_PAD, type ShapeGeom } from "./shapes";
import { fitText, layoutText, measure, type TextLayout } from "./text";
import { cssFont, fontSizeOf, PLAIN, textStyleOf, type TextStyle } from "./textStyle";
import { parseComments } from "@open-board/schema";
import {
  ACCENT, ACTIVE_THEME, DRAW_SIZE, FONT_SIZE, FRAME_BG, FRAME_BORDER, FRAME_LABEL, GEO_PADDING, HANDLE_FILL, INK, LABEL_BG,
  OUTLINE, PALETTE, STICKY_MIN_FONT, STICKY_PADDING, STROKE_WIDTH, font, type ColorName,
} from "./theme";
import { densify, EFFECT_MIN_ZOOM, ellipseRing, fillSurface, luminance, rectSurfacePath, wobblePath } from "./effects";
import type { SurfaceToken } from "@open-board/schema";

export interface RenderEnv {
  zoom: number;
  geom: (s: ShapeRecord) => ShapeGeom;
  /** Shape whose text is being edited in the DOM overlay (skip its text). */
  editingId?: string | null;
  /** Shapes drawn faded (eraser preview). */
  faded?: ReadonlySet<string>;
  /** Draw link/comment badges (off for export). */
  badges?: boolean;
}

// ---------- shared layout helpers (also used by SVG export and the text editor) ----------
export function stickyLayout(s: ShapeOf<"sticky">): TextLayout {
  return fitText(
    s.props.text,
    fontSizeOf("sticky", s.props),
    Math.max(1, s.props.w - STICKY_PADDING * 2),
    Math.max(1, s.props.h - STICKY_PADDING * 2),
    STICKY_MIN_FONT,
    textStyleOf(s.props),
  );
}

export function geoLayout(s: ShapeOf<"geo">): TextLayout {
  return layoutText(s.props.text, fontSizeOf("geo", s.props), Math.max(1, s.props.w - GEO_PADDING * 2), textStyleOf(s.props));
}

/** Border width of a geo shape (0 = no border). */
export const geoStrokeWidth = (s: ShapeOf<"geo">) => s.props.strokeWidth ?? STROKE_WIDTH[s.props.size];

/** Text color and highlight for a text-bearing shape. */
export function textPaint(s: ShapeOf<"sticky"> | ShapeOf<"text"> | ShapeOf<"geo">): { color: string; highlight: string | null } {
  const p = s.props;
  const highlight = p.highlight ? PALETTE[p.highlight].note : null;
  if (p.textColor) return { color: PALETTE[p.textColor].solid, highlight };
  if (s.type === "sticky") return { color: PALETTE[s.props.color].noteText, highlight };
  if (s.type === "geo") return { color: geoColors(s).text, highlight };
  return { color: PALETTE[s.props.color].solid, highlight };
}

/** Readable text on a fill: theme ink when it contrasts, else dark or white. */
export const readableOn = (bg: string) => {
  const light = luminance(bg) > 0.4;
  const ink = INK;
  if ((luminance(ink) > 0.4) !== light) return ink;
  return light ? "#1d1f23" : "#ffffff";
};

export function geoColors(s: ShapeOf<"geo">) {
  const sw = PALETTE[s.props.color];
  const fw = PALETTE[(s.props.fillColor ?? s.props.color) as ColorName];
  const fill = s.props.fill === "solid" ? fw.solid : s.props.fill === "semi" ? fw.semi : s.props.fill === "white" ? PALETTE.white.semi : null;
  const stroke = s.props.color === "white" ? OUTLINE : sw.solid;
  const text = s.props.fill === "solid" ? readableOn(fw.solid) : s.props.fill === "white" ? readableOn(PALETTE.white.semi) : INK;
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
  st: TextStyle = PLAIN, highlight: string | null = null,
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
  const t = textX(align, box.x, box.w);
  const spans = st.underline || st.strike || highlight
    ? l.lines.map((line) => {
        const w = measure(line, l.fontSize, st);
        return { x: t.align === "center" ? t.x - w / 2 : t.align === "right" ? t.x - w : t.x, w };
      })
    : null;
  if (highlight && spans) {
    ctx.fillStyle = highlight;
    l.lines.forEach((line, i) => {
      if (!line) return;
      const pad = l.fontSize * 0.12;
      ctx.fillRect(spans[i]!.x - pad, top + i * l.lineHeight + l.lineHeight * 0.08, spans[i]!.w + pad * 2, l.lineHeight * 0.84);
    });
  }
  ctx.font = cssFont(l.fontSize, st);
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = t.align;
  l.lines.forEach((line, i) => ctx.fillText(line, t.x, top + i * l.lineHeight + l.lineHeight / 2));
  if (spans && (st.underline || st.strike)) {
    const th = Math.max(1, l.fontSize / 15);
    l.lines.forEach((line, i) => {
      if (!line) return;
      const mid = top + i * l.lineHeight + l.lineHeight / 2;
      const sp = spans[i]!;
      if (st.underline) ctx.fillRect(sp.x, mid + l.fontSize * 0.42, sp.w, th);
      if (st.strike) ctx.fillRect(sp.x, mid - th / 2 + l.fontSize * 0.04, sp.w, th);
    });
  }
}

/** Corner badges (link, comments) for a shape: page-space boxes, newest first. */
export function shapeBadges(s: ShapeRecord, box: Box, zoom: number): Array<{ kind: "link" | "comment"; box: Box; count?: number }> {
  const out: Array<{ kind: "link" | "comment"; box: Box; count?: number }> = [];
  const size = 22 / zoom;
  const gap = 4 / zoom;
  // Just above the top-right corner, clear of the resize handle.
  let x = box.x + box.w - size;
  const y = box.y - size - 8 / zoom;
  const p = s.props as Record<string, unknown>;
  const comments = parseComments(s.meta).length;
  if (comments) {
    out.push({ kind: "comment", box: { x, y, w: size, h: size }, count: comments });
    x -= size + gap;
  }
  if (typeof p.link === "string" && p.link) out.push({ kind: "link", box: { x, y, w: size, h: size } });
  return out;
}

function drawBadges(ctx: CanvasRenderingContext2D, s: ShapeRecord, box: Box, zoom: number) {
  const badges = shapeBadges(s, box, zoom);
  if (!badges.length) return;
  for (const b of badges) {
    const r = b.box.w / 2;
    const cx = b.box.x + r;
    const cy = b.box.y + r;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = b.kind === "comment" ? ACCENT : HANDLE_FILL;
    ctx.fill();
    ctx.lineWidth = 1 / zoom;
    ctx.strokeStyle = b.kind === "comment" ? ACCENT : OUTLINE;
    ctx.stroke();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1 / zoom, 1 / zoom);
    if (b.kind === "comment") {
      ctx.fillStyle = "#ffffff";
      ctx.font = font(11, 700);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.count! > 99 ? "99+" : String(b.count), 0, 0.5);
    } else {
      // Two linked rounded bars.
      ctx.strokeStyle = readableOn(HANDLE_FILL);
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.rotate(-Math.PI / 4);
      ctx.beginPath();
      ctx.roundRect(-7, -2.5, 8, 5, 2.5);
      ctx.roundRect(-1, -2.5, 8, 5, 2.5);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function traceGeo(ctx: CanvasRenderingContext2D | Path2D, s: ShapeOf<"geo">) {
  const { x, y } = s;
  const { w, h } = s.props;
  const pts = geoPoints(s.props.geo, { x, y, w, h });
  if (pts) {
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
    ctx.closePath();
    return;
  }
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

/** Geo outline with theme radius/wobble applied. Hit-testing still uses the plain geometry. */
export function geoSurfacePath(s: ShapeOf<"geo">, tok: SurfaceToken): Path2D {
  const b = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  const geo = s.props.geo;
  if (geo === "rectangle" || (geo === "rounded" && tok.wobble)) return rectSurfacePath(b, { ...tok, radius: geo === "rounded" ? Math.max(tok.radius ?? 0, 24) : tok.radius }, s.id);
  if (tok.wobble) {
    const pts = geo === "ellipse" ? ellipseRing(b) : geoPoints(geo, b);
    if (pts) return wobblePath(geo === "ellipse" ? pts : densify(pts, 60), tok.wobble, s.id, geo === "ellipse");
  }
  const p = new Path2D();
  traceGeo(p, s);
  return p;
}

function lineShadow(ctx: CanvasRenderingContext2D, z: number) {
  const sh = ACTIVE_THEME.line.shadow;
  if (!sh || z < EFFECT_MIN_ZOOM) return;
  const m = ctx.getTransform?.();
  const k = m ? Math.hypot(m.a, m.b) || 1 : 1;
  ctx.shadowColor = sh.color;
  ctx.shadowBlur = sh.blur * k;
  ctx.shadowOffsetX = sh.x * k;
  ctx.shadowOffsetY = sh.y * k;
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
      const tok = ACTIVE_THEME.sticky;
      const path = rectSurfacePath({ x, y, w, h }, tok, s.id);
      fillSurface(ctx, path, { x, y, w, h }, sw.note, tok, z);
      const border = tok.border === undefined ? (s.props.color === "white" ? OUTLINE : null) : tok.border;
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 1 / z;
        ctx.stroke(path);
      }
      if (env.editingId !== s.id && s.props.text && z * 200 > 24) {
        const inner = { x: x + STICKY_PADDING, y: y + STICKY_PADDING, w: w - STICKY_PADDING * 2, h: h - STICKY_PADDING * 2 };
        ctx.save();
        ctx.clip(path);
        const paint = textPaint(s);
        drawLines(ctx, stickyLayout(s), inner, s.props.align, paint.color, z, true, textStyleOf(s.props), paint.highlight);
        ctx.restore();
      }
      break;
    }
    case "text": {
      if (env.editingId === s.id) break;
      const l = textLayoutFor(s);
      const b = g.box;
      const paint = textPaint(s);
      drawLines(ctx, l, { x: b.x + TEXT_PAD, y: b.y + TEXT_PAD, w: b.w - TEXT_PAD * 2, h: b.h }, s.props.align, paint.color, z, false, textStyleOf(s.props), paint.highlight);
      break;
    }
    case "geo": {
      const c = geoColors(s);
      const sw = geoStrokeWidth(s);
      const tok = ACTIVE_THEME.geo;
      const path = geoSurfacePath(s, tok);
      if (c.fill) fillSurface(ctx, path, { x: s.x, y: s.y, w: s.props.w, h: s.props.h }, c.fill, tok, z);
      if (sw > 0) {
        ctx.lineWidth = sw;
        ctx.strokeStyle = c.stroke;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (s.props.dash !== "solid" && z > 0.25) ctx.setLineDash(dashArray(s.props.dash, sw));
        ctx.stroke(path);
        ctx.setLineDash([]);
      } else if (!c.fill && z > 0.2) {
        // No border and no fill: a faint outline so the shape stays findable.
        ctx.lineWidth = 1 / z;
        ctx.strokeStyle = OUTLINE;
        ctx.setLineDash([4 / z, 4 / z]);
        ctx.stroke(path);
        ctx.setLineDash([]);
      }
      if (s.props.text && env.editingId !== s.id) {
        const inner = { x: s.x + GEO_PADDING, y: s.y + GEO_PADDING, w: s.props.w - GEO_PADDING * 2, h: s.props.h - GEO_PADDING * 2 };
        const paint = textPaint(s);
        drawLines(ctx, geoLayout(s), inner, s.props.align, paint.color, z, true, textStyleOf(s.props), paint.highlight);
      }
      break;
    }
    case "arrow": {
      const route = g.path ?? g.outline;
      const a = route[0]!;
      const b = route[route.length - 1]!;
      const sw = STROKE_WIDTH[s.props.size];
      const color = s.props.color === "white" ? OUTLINE : PALETTE[s.props.color].solid;
      lineShadow(ctx, z);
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
        ctx.shadowColor = "transparent";
        ctx.fillStyle = LABEL_BG;
        ctx.fillRect(box.x - 4, box.y - 2, box.w + 8, box.h + 4);
        drawLines(ctx, l, box, "middle", color, z, false);
      }
      break;
    }
    case "draw": {
      const color = PALETTE[s.props.color].solid;
      if (!s.props.isHighlighter) lineShadow(ctx, z);
      ctx.translate(s.x, s.y);
      ctx.fillStyle = color;
      if (s.props.isHighlighter) ctx.globalAlpha *= 0.35;
      ctx.fill(drawPath(s));
      break;
    }
    case "frame": {
      const { x, y } = s;
      const { w, h } = s.props;
      const tok = ACTIVE_THEME.frame;
      const path = rectSurfacePath({ x, y, w, h }, tok, s.id);
      fillSurface(ctx, path, { x, y, w, h }, FRAME_BG, tok, z);
      ctx.strokeStyle = FRAME_BORDER;
      ctx.lineWidth = 1 / z;
      ctx.stroke(path);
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
  if (env.badges !== false && (s.type === "sticky" || s.type === "text" || s.type === "geo") && z > 0.15) drawBadges(ctx, s, g.box, z);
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
