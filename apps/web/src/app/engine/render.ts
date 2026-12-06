import getStroke from "perfect-freehand";
import type { ShapeOf, ShapeRecord } from "@open-board/schema";
import type { Box, Vec } from "./camera";
import { shapeParts, trace } from "@open-board/shapes";
import { headFrom, polylineMid } from "./arrows";
import { boxCenter } from "./geom";
import { frameLabelBox, frameLabelPx, textLayoutFor, TEXT_PAD, type ShapeGeom } from "./shapes";
import { autoFitText, fitText, layoutText, measure, type TextLayout } from "./text";
import { cssFont, fontSizeOf, FRAME_TITLE, isAutoFit, PLAIN, textStyleOf, type TextStyle } from "./textStyle";
import { decimate, opsToD, roughActive, roughPath, roundedRectD, type RoughSource } from "./rough";
import { drawEmoji, drawGif } from "./media";
import { drawEmbedCard } from "./embedCard";
import { iconColor, iconImage } from "./iconImages";
import {
  ACCENT, ACTIVE_THEME, CANVAS_BG, DRAW_SIZE, FONT_SIZE, FRAME_BG, FRAME_BORDER, FRAME_LABEL, GEO_PADDING, HANDLE_FILL, INK, LABEL_BG,
  OUTLINE, PALETTE, swatch, STICKY_MIN_FONT, STICKY_PADDING, STROKE_WIDTH, autoFitMax, font, GEO_MIN_FONT, type ColorName,
} from "./theme";
import { cachedPath, densify, EFFECT_MIN_ZOOM, ellipseRing, fillSurface, glassOver, luminance, rectSurfacePath, rectSurfaceRing, wobblePath, wobbleRing } from "./effects";
import type { SurfaceToken } from "@open-board/schema";
import { drawActivity, drawJoinCard, NO_ENGAGE, type EngageCardContext } from "./activityCard";

export interface RenderEnv {
  zoom: number;
  geom: (s: ShapeRecord) => ShapeGeom;
  /** Shape whose text is being edited in the DOM overlay (skip its text). */
  editingId?: string | null;
  /** Shapes drawn faded (eraser preview). */
  faded?: ReadonlySet<string>;
  /** Draw link badges (off for export). */
  badges?: boolean;
  /** Play GIFs (live canvas). Off for exports, which take the current frame. */
  animate?: boolean;
  /** Draw only GIF frames already loaded; never load or evict videos (PNG export). */
  stillMedia?: boolean;
  /** Frosted glass backdrop blur (Glass theme). Off while dragging a crowded board. Default on. */
  frost?: boolean;
  /** Live engage session info for activity and join cards (read at draw time). */
  engage?: EngageCardContext;
  /** Export: draw zoom-gated effects (rough strokes) regardless of zoom. */
  exporting?: boolean;
  /** Shapes drawn dimmed (flow play-through). Never set for exports. */
  dim?: (s: ShapeRecord) => boolean;
}

// ---------- hand-drawn (rough) outlines ----------
/** Cache key and source for a shape's rough outline (local coords), or null to keep plain strokes. */
export interface RoughSpec { key: string; src: () => RoughSource }

/** Rough outline of a rectangular surface (sticky, frame, rectangle geo). */
export function rectRough(kind: string, id: string, w: number, h: number, radius: number): RoughSpec {
  return { key: `${kind}|${id}|${w}|${h}|${radius}`, src: () => ({ d: roundedRectD(w, h, radius) }) };
}

/** Rough outline for a geo shape's body (mirrors geoSurfacePath without wobble); null for layered shapes. */
export function geoRough(s: ShapeOf<"geo">): RoughSpec | null {
  const parts = geoParts(s);
  if (parts.def.layered) return null;
  const { w, h, geo } = s.props;
  if (geo === "rectangle") return rectRough("geo", s.id, w, h, ACTIVE_THEME.geo.radius ?? 0);
  return { key: `geo|${s.id}|${geo}|${w}|${h}|${s.props.flipX ? 1 : 0}${s.props.flipY ? 1 : 0}`, src: () => ({ d: opsToD(geoParts(s).body) }) };
}

const arrowRoughMemo = new WeakMap<Vec[], { id: string; kind: string | undefined; spec: RoughSpec }>();
/** Rough shaft for an arrow route (local coords: relative to route[0]). Memoized on the route array (cached geometry). */
export function arrowRough(s: ShapeOf<"arrow">, route: Vec[]): RoughSpec {
  const m = arrowRoughMemo.get(route);
  if (m && m.id === s.id && m.kind === s.props.kind) return m.spec;
  const spec = buildArrowRough(s, route);
  arrowRoughMemo.set(route, { id: s.id, kind: s.props.kind, spec });
  return spec;
}

function buildArrowRough(s: ShapeOf<"arrow">, route: Vec[]): RoughSpec {
  const o = route[0]!;
  const curve = s.props.kind === "curved";
  const pts = (curve ? decimate(route) : route).map((p) => ({ x: Math.round((p.x - o.x) * 2) / 2, y: Math.round((p.y - o.y) * 2) / 2 }));
  return { key: `arrow|${s.id}|${curve ? "c" : "l"}|${pts.map((p) => `${p.x},${p.y}`).join(";")}`, src: () => ({ points: pts, curve }) };
}

/** Stroke a rough outline at (x, y). */
function strokeRough(ctx: CanvasRenderingContext2D, id: string, spec: RoughSpec, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.stroke(roughPath(spec.key, id, spec.src));
  ctx.restore();
}

/** Alpha multiplier for a dash style ("dashed" is faint on themes that set line.faintDash). */
export function dashAlpha(dash: string): number {
  return dash === "dashed" ? ACTIVE_THEME.line.faintDash ?? 1 : 1;
}

/** Opacity of shapes a flow play-through has not reached yet. */
export const FLOW_DIM_ALPHA = 0.35;

// ---------- shared layout helpers (also used by SVG export and the text editor) ----------
export function stickyLayout(s: ShapeOf<"sticky">): TextLayout {
  const w = Math.max(1, s.props.w - STICKY_PADDING * 2);
  const h = Math.max(1, s.props.h - STICKY_PADDING * 2);
  const st = textStyleOf(s.props, "sticky");
  // Auto (no fontSize): grow or shrink to fill the note. Own size: shrink only.
  if (fitsText(s)) return autoFitText(s.props.text, w, h, STICKY_MIN_FONT, autoFitMax(s.props.size, h), st);
  return fitText(s.props.text, fontSizeOf("sticky", s.props), w, h, STICKY_MIN_FONT, st);
}

/** True when the shape's text auto-fits its box: stickies and shapes without their own fontSize (not labels under a shape). */
export function fitsText(s: ShapeRecord): boolean {
  if (s.type === "sticky") return isAutoFit(s.props);
  if (s.type === "geo") return isAutoFit(s.props) && geoParts(s).text.y < s.props.h;
  return false;
}

/** Geometry of a geo shape at its size, mirrored by its flipX / flipY. */
export function geoParts(s: ShapeOf<"geo">) {
  return shapeParts(s.props.geo, s.props.w, s.props.h, !!s.props.flipX, !!s.props.flipY);
}

/** Page-space label box of a geo shape: the shape's text area minus padding. */
export function geoTextBox(s: ShapeOf<"geo">): Box {
  const t = geoParts(s).text;
  if (t.y >= s.props.h) {
    // Label under the shape: grows downward from just below it.
    const l = layoutText(s.props.text, fontSizeOf("geo", s.props), t.w, textStyleOf(s.props, "geo"));
    return { x: s.x + t.x, y: s.y + t.y, w: t.w, h: Math.max(l.height, l.lineHeight) };
  }
  const pad = Math.min(GEO_PADDING, t.w / 4, t.h / 4);
  return { x: s.x + t.x + pad, y: s.y + t.y + pad, w: Math.max(1, t.w - pad * 2), h: Math.max(1, t.h - pad * 2) };
}

function geoTextWidth(s: ShapeOf<"geo">): number {
  const t = geoParts(s).text;
  if (t.y >= s.props.h) return t.w;
  return Math.max(1, t.w - Math.min(GEO_PADDING, t.w / 4, t.h / 4) * 2);
}

export function geoLayout(s: ShapeOf<"geo">): TextLayout {
  const st = textStyleOf(s.props, "geo");
  // Auto (no fontSize) fits the shape's text area; labels under the shape and own sizes don't fit.
  if (fitsText(s)) {
    const box = geoTextBox(s);
    return autoFitText(s.props.text, box.w, box.h, GEO_MIN_FONT, autoFitMax(s.props.size, box.h), st);
  }
  return layoutText(s.props.text, fontSizeOf("geo", s.props), geoTextWidth(s), st);
}

/** Border width of a geo shape (0 = no border). */
export const geoStrokeWidth = (s: ShapeOf<"geo">) => s.props.strokeWidth ?? STROKE_WIDTH[s.props.size];

/** Text color and highlight for a text-bearing shape. */
export function textPaint(s: ShapeOf<"sticky"> | ShapeOf<"text"> | ShapeOf<"geo">): { color: string; highlight: string | null } {
  const p = s.props;
  const highlight = p.highlight ? swatch(p.highlight).note : null;
  if (p.textColor) return { color: swatch(p.textColor).solid, highlight };
  if (s.type === "sticky") return { color: swatch(s.props.color).noteText, highlight };
  if (s.type === "geo") return { color: geoColors(s).text, highlight };
  return { color: swatch(s.props.color).solid, highlight };
}

const contrast = (a: string, b: string) => {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
/** Readable text on a fill: theme ink, dark or white, whichever contrasts most (WCAG ratio). */
export const readableOn = (bg: string) => {
  let best = INK;
  for (const c of ["#1d1f23", "#ffffff"]) if (contrast(c, bg) > contrast(best, bg) + 0.01) best = c;
  return best;
};
/** Fill paint for a fill kind and palette entry (shared by geo shapes and icon backgrounds). */
function fillPaint(fill: string | undefined, fw: { solid: string; semi: string }): string | null {
  return fill === "solid" ? fw.solid : fill === "semi" ? fw.semi : fill === "white" ? PALETTE.white.semi : null;
}

/** Background box behind an icon: opaque fill and/or outline (null = none). */
export function iconBackground(s: ShapeOf<"icon">): { fill: string | null; stroke: string | null; radius: number; width: number } {
  const p = s.props;
  const fill = fillPaint(p.fill, swatch(p.fillColor ?? "white"));
  const stroke = p.strokeColor ? (p.strokeColor === "white" ? OUTLINE : swatch(p.strokeColor).solid) : null;
  return { fill, stroke, radius: Math.min(p.w, p.h) * 0.12, width: STROKE_WIDTH.s };
}

/** Glass tint alpha for a geo shape's fill, or null when the theme has no glass. "Solid" means opaque, even on glass. */
export function geoGlassAlpha(s: ShapeOf<"geo">): number | null {
  const g = ACTIVE_THEME.geo.glass;
  if (!g) return null;
  return s.props.fill === "solid" ? 1 : g.alpha;
}

/** The color a geo fill reads as on screen: glass blends it with the board behind. */
export function geoVisibleFill(s: ShapeOf<"geo">, fill: string): string {
  const a = geoGlassAlpha(s);
  return a === null ? fill : glassOver(fill, a, CANVAS_BG);
}

export function geoColors(s: ShapeOf<"geo">) {
  const sw = swatch(s.props.color);
  const fw = swatch(s.props.fillColor ?? s.props.color);
  const parts = geoParts(s);
  // Open shapes have no fill; labels under the shape sit on the board.
  if (parts.def.open || parts.text.y >= s.props.h) return { fill: parts.def.open ? null : fillPaint(s.props.fill, fw), stroke: s.props.color === "white" ? OUTLINE : sw.solid, text: INK };
  const fill = fillPaint(s.props.fill, fw);
  const stroke = s.props.color === "white" ? OUTLINE : sw.solid;
  const text = s.props.fill === "solid" ? (geoGlassAlpha(s) === null && fw.solidText) || readableOn(geoVisibleFill(s, fw.solid)) : s.props.fill === "white" ? readableOn(geoVisibleFill(s, PALETTE.white.semi)) : INK;
  return { fill, stroke, text };
}

export function dashArray(dash: string, w: number): number[] {
  if (dash === "dashed") return [w * 3, w * 2.5];
  if (dash === "dotted") return [0.01, w * 2.5];
  if (dash === "dashdot") return [w * 3, w * 2, 0.01, w * 2];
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

/** Canvas tracking where supported (Chrome, Safari 18+, Firefox 115+); older browsers draw untracked. */
function setLetterSpacing(ctx: CanvasRenderingContext2D, px: number) {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in c) c.letterSpacing = `${px}px`;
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
  setLetterSpacing(ctx, st.letterSpacing * l.fontSize);
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = t.align;
  l.lines.forEach((line, i) => ctx.fillText(line, t.x, top + i * l.lineHeight + l.lineHeight / 2));
  setLetterSpacing(ctx, 0);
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

/** Corner badges (link) for a shape: page-space boxes. Comments are DOM pins (ui/Comments.tsx). */
export function shapeBadges(s: ShapeRecord, box: Box, zoom: number): Array<{ kind: "link"; box: Box }> {
  const out: Array<{ kind: "link"; box: Box }> = [];
  const size = 22 / zoom;
  // Just above the top-right corner, clear of the resize handle.
  const x = box.x + box.w - size;
  const y = box.y - size - 8 / zoom;
  const p = s.props as Record<string, unknown>;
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
    ctx.fillStyle = HANDLE_FILL;
    ctx.fill();
    ctx.lineWidth = 1 / zoom;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1 / zoom, 1 / zoom);
    {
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
  trace(ctx, geoParts(s).body, s.x, s.y);
}

/** Draw a geo shape's outline, details and ink (shared by canvas render and PNG export). */
function paintGeo(ctx: CanvasRenderingContext2D, s: ShapeOf<"geo">, z: number, frost: boolean, rough = false) {
  const c = geoColors(s);
  const sw = geoStrokeWidth(s);
  const parts = geoParts(s);
  const { def } = parts;
  ctx.lineWidth = sw;
  ctx.strokeStyle = c.stroke;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const dash = def.dash ?? s.props.dash;
  const fill = def.open ? null : c.fill;
  const glassAlpha = geoGlassAlpha(s);
  const strokeBody = (path?: Path2D, spec?: RoughSpec | null) => {
    const stroke = () => (spec ? strokeRough(ctx, s.id, spec, s.x, s.y) : path ? ctx.stroke(path) : ctx.stroke());
    if (sw > 0) {
      if (dash !== "solid" && z > 0.25) ctx.setLineDash(dashArray(dash, sw));
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * dashAlpha(dash);
      stroke();
      ctx.globalAlpha = a;
      ctx.setLineDash([]);
    } else if (!fill && z > 0.2) {
      // No border and no fill: a faint outline so the shape stays findable.
      ctx.lineWidth = 1 / z;
      ctx.strokeStyle = OUTLINE;
      ctx.setLineDash([4 / z, 4 / z]);
      stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = sw;
      ctx.strokeStyle = c.stroke;
    }
  };
  if (def.layered) {
    // Back-to-front: each subpath gets its own fill and stroke.
    let start = 0;
    const b = parts.body;
    for (let i = 0; i <= b.length; i++) {
      if (i === b.length || (i > start && b[i]![0] === "M")) {
        ctx.beginPath();
        trace(ctx, b.slice(start, i), s.x, s.y);
        if (fill) {
          // Layered parts overlap each other: glass is tint only here (no frost/rim).
          const a = ctx.globalAlpha;
          if (glassAlpha !== null) ctx.globalAlpha = a * glassAlpha;
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.globalAlpha = a;
        }
        strokeBody();
        start = i;
      }
    }
  } else {
    const tok = ACTIVE_THEME.geo;
    const path = geoSurfacePath(s, tok);
    // "Solid" means opaque, even on a glass theme (the glass highlight stays).
    if (fill) fillSurface(ctx, path, { x: s.x, y: s.y, w: s.props.w, h: s.props.h }, fill, tok, z, { frost, alpha: glassAlpha ?? undefined });
    ctx.beginPath();
    ctx.lineWidth = sw;
    ctx.strokeStyle = c.stroke;
    strokeBody(path, rough && sw > 0 ? geoRough(s) : null);
  }
  // Details on a solid fill would vanish in the border color; use a readable one.
  const detail = s.props.fill === "solid" && fill ? readableOn(geoVisibleFill(s, fill)) : c.stroke;
  if (parts.ink.length) {
    ctx.beginPath();
    trace(ctx, parts.ink, s.x, s.y);
    ctx.fillStyle = detail;
    ctx.fill("evenodd");
  }
  if (parts.lines.length) {
    // Inner details keep a visible line even when the border is off.
    ctx.lineWidth = sw > 0 ? sw : STROKE_WIDTH[s.props.size];
    ctx.beginPath();
    ctx.strokeStyle = detail;
    trace(ctx, parts.lines, s.x, s.y);
    ctx.stroke();
  }
}


/** Geo outline with theme radius/wobble applied. Hit-testing still uses the plain geometry. */
export function geoSurfacePath(s: ShapeOf<"geo">, tok: SurfaceToken): Path2D {
  const b = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  const geo = s.props.geo;
  if (geo === "rectangle" || (geo === "rounded" && tok.wobble)) return rectSurfacePath(b, { ...tok, radius: geo === "rounded" ? Math.max(tok.radius ?? 0, 24) : tok.radius }, s.id);
  const wob = tok.wobble;
  if (wob && geo === "ellipse") return cachedPath(`ellipse|${s.id}|${b.x}|${b.y}|${b.w}|${b.h}|${wob}`, () => wobblePath(ellipseRing(b), wob, s.id, true));
  if (wob) {
    // Straight-edged single outlines (diamond, hexagon, star...) get organic edges too.
    const key = `geo|${geo}|${s.id}|${b.x}|${b.y}|${b.w}|${b.h}|${wob}|${s.props.flipX ? 1 : 0}${s.props.flipY ? 1 : 0}`;
    return cachedPath(key, () => {
      const body = geoParts(s).body;
      if (body.filter((o) => o[0] === "M").length === 1 && body.every((o) => o[0] === "M" || o[0] === "L" || o[0] === "Z")) {
        const pts = body.filter((o) => o[0] !== "Z").map((o) => ({ x: (o[1] as number) + b.x, y: (o[2] as number) + b.y }));
        if (pts.length >= 3) return wobblePath(densify(pts, 24), wob, s.id, true);
      }
      const p = new Path2D();
      traceGeo(p, s);
      return p;
    });
  }
  const p = new Path2D();
  traceGeo(p, s);
  return p;
}

/**
 * The outline a shape is actually drawn with under the active theme (rounded
 * corners, organic wobble), unrotated page coords; null when it is the plain
 * geometry. Arrows attach to it so they touch the drawn edge.
 */
export function surfaceOutline(s: ShapeRecord): Vec[] | null {
  if (s.type === "sticky" || s.type === "frame") {
    return rectSurfaceRing({ x: s.x, y: s.y, w: s.props.w, h: s.props.h }, s.type === "sticky" ? ACTIVE_THEME.sticky : ACTIVE_THEME.frame, s.id);
  }
  if (s.type !== "geo") return null;
  const tok = ACTIVE_THEME.geo;
  const b = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  const geo = s.props.geo;
  // Mirrors geoSurfacePath.
  if (geo === "rectangle" || (geo === "rounded" && tok.wobble)) {
    return rectSurfaceRing(b, { ...tok, radius: geo === "rounded" ? Math.max(tok.radius ?? 0, 24) : tok.radius }, s.id);
  }
  const wob = tok.wobble;
  if (!wob) return null;
  if (geo === "ellipse") return wobbleRing(ellipseRing(b), wob, s.id, true);
  const body = geoParts(s).body;
  if (body.filter((o) => o[0] === "M").length === 1 && body.every((o) => o[0] === "M" || o[0] === "L" || o[0] === "Z")) {
    const pts = body.filter((o) => o[0] !== "Z").map((o) => ({ x: (o[1] as number) + b.x, y: (o[2] as number) + b.y }));
    if (pts.length >= 3) return wobbleRing(densify(pts, 24), wob, s.id, true);
  }
  return null;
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
  const rough = roughActive(env.zoom, env.exporting);
  ctx.save();
  ctx.globalAlpha = s.opacity * (env.faded?.has(s.id) ? 0.3 : env.dim?.(s) ? FLOW_DIM_ALPHA : 1);
  withRotation(ctx, g.box, g.rotation);
  const z = env.zoom;
  switch (s.type) {
    case "sticky": {
      const sw = swatch(s.props.color);
      const { x, y } = s;
      const { w, h } = s.props;
      const tok = ACTIVE_THEME.sticky;
      const path = rectSurfacePath({ x, y, w, h }, tok, s.id);
      fillSurface(ctx, path, { x, y, w, h }, sw.note, tok, z, { frost: env.frost !== false });
      const border = tok.border === undefined ? (s.props.color === "white" ? OUTLINE : null) : tok.border;
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = tok.borderWidth ?? 1 / z;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (rough) strokeRough(ctx, s.id, rectRough("sticky", s.id, w, h, tok.radius ?? 0), x, y);
        else ctx.stroke(path);
      }
      if (env.editingId !== s.id && s.props.text && z * 200 > 24) {
        const inner = { x: x + STICKY_PADDING, y: y + STICKY_PADDING, w: w - STICKY_PADDING * 2, h: h - STICKY_PADDING * 2 };
        ctx.save();
        ctx.clip(path);
        const paint = textPaint(s);
        drawLines(ctx, stickyLayout(s), inner, s.props.align, paint.color, z, true, textStyleOf(s.props, "sticky"), paint.highlight);
        ctx.restore();
      }
      break;
    }
    case "text": {
      if (env.editingId === s.id) break;
      const l = textLayoutFor(s);
      const b = g.box;
      const paint = textPaint(s);
      drawLines(ctx, l, { x: b.x + TEXT_PAD, y: b.y + TEXT_PAD, w: b.w - TEXT_PAD * 2, h: b.h }, s.props.align, paint.color, z, false, textStyleOf(s.props, "text"), paint.highlight);
      break;
    }
    case "geo": {
      paintGeo(ctx, s, z, env.frost !== false, rough);
      if (s.props.text && env.editingId !== s.id) {
        const paint = textPaint(s);
        drawLines(ctx, geoLayout(s), geoTextBox(s), s.props.align, paint.color, z, true, textStyleOf(s.props, "geo"), paint.highlight);
      }
      break;
    }
    case "arrow": {
      const route = g.path ?? g.outline;
      const a = route[0]!;
      const b = route[route.length - 1]!;
      const sw = STROKE_WIDTH[s.props.size];
      const color = s.props.color === "white" ? OUTLINE : swatch(s.props.color).solid;
      lineShadow(ctx, z);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = sw;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (s.props.dash !== "solid" && z > 0.25) ctx.setLineDash(dashArray(s.props.dash, sw));
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * dashAlpha(s.props.dash);
      if (rough) strokeRough(ctx, s.id, arrowRough(s, route), a.x, a.y);
      else {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        for (let i = 1; i < route.length; i++) ctx.lineTo(route[i]!.x, route[i]!.y);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha;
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
      head(b, headFrom(route, "end"), s.props.arrowheadEnd);
      head(a, headFrom(route, "start"), s.props.arrowheadStart);
      if (s.props.text && env.editingId !== s.id) {
        const l = layoutText(s.props.text, FONT_SIZE[s.props.size], 240, PLAIN);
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
      const color = swatch(s.props.color).solid;
      if (!s.props.isHighlighter) lineShadow(ctx, z);
      ctx.translate(s.x, s.y);
      ctx.fillStyle = color;
      if (s.props.isHighlighter) ctx.globalAlpha *= 0.35;
      ctx.fill(drawPath(s));
      break;
    }
    case "icon": {
      const { x, y } = s;
      const { w, h } = s.props;
      const bg = iconBackground(s);
      if (bg.fill || bg.stroke) {
        // Opaque box behind the icon (plain fill, not a themed surface).
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, bg.radius);
        if (bg.fill) {
          ctx.fillStyle = bg.fill;
          ctx.fill();
        }
        if (bg.stroke) {
          ctx.lineWidth = bg.width;
          ctx.strokeStyle = bg.stroke;
          ctx.stroke();
        }
      }
      const img = iconImage(s.props.svg, iconColor(s));
      if (img && (s.props.flipX || s.props.flipY)) {
        ctx.save();
        ctx.translate(x + w / 2, y + h / 2);
        ctx.scale(s.props.flipX ? -1 : 1, s.props.flipY ? -1 : 1);
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.restore();
      } else if (img) ctx.drawImage(img, x, y, w, h);
      else {
        // Still decoding: a soft placeholder so the shape is visible and clickable.
        ctx.fillStyle = "rgba(29, 31, 35, 0.06)";
        ctx.fillRect(x, y, w, h);
      }
      break;
    }
    case "emoji":
      drawEmoji(ctx, s, z);
      break;
    case "gif":
      drawGif(ctx, s, { animate: !!env.animate, still: !!env.stillMedia });
      break;
    case "embed":
      drawEmbedCard(ctx, s, z);
      break;
    case "activity":
      drawActivity(ctx, s, { zoom: z, engage: env.engage ?? NO_ENGAGE, frost: env.frost !== false, animate: !!env.animate && z >= EFFECT_MIN_ZOOM });
      break;
    case "joincard":
      drawJoinCard(ctx, s, { zoom: z, engage: env.engage ?? NO_ENGAGE, frost: env.frost !== false });
      break;
    case "frame": {
      const { x, y } = s;
      const { w, h } = s.props;
      const tok = ACTIVE_THEME.frame;
      const path = rectSurfacePath({ x, y, w, h }, tok, s.id);
      fillSurface(ctx, path, { x, y, w, h }, FRAME_BG, tok, z, { frost: env.frost !== false });
      ctx.strokeStyle = FRAME_BORDER;
      ctx.lineWidth = tok.borderWidth ?? 1 / z;
      if (rough) strokeRough(ctx, s.id, rectRough("frame", s.id, w, h, tok.radius ?? 0), x, y);
      else ctx.stroke(path);
      if (env.editingId !== s.id) {
        const lb = frameLabelBox(s, z);
        const fpx = frameLabelPx(z);
        ctx.font = cssFont(fpx, FRAME_TITLE);
        setLetterSpacing(ctx, FRAME_TITLE.letterSpacing * fpx);
        ctx.fillStyle = FRAME_LABEL;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.save();
        ctx.beginPath();
        ctx.rect(lb.x, lb.y, lb.w, lb.h);
        ctx.clip();
        const name = s.props.name || "Frame";
        ctx.fillText(name, lb.x, lb.y + lb.h / 2);
        if (FRAME_TITLE.underline) {
          // Heading underline, like notes.
          const tw = Math.min(lb.w, measure(name, fpx, FRAME_TITLE));
          ctx.fillRect(lb.x, lb.y + lb.h / 2 + fpx * 0.45, tw, Math.max(1.5 / z, fpx * 0.08));
        }
        ctx.restore();
        setLetterSpacing(ctx, 0);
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
