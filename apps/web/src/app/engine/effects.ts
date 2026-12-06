/**
 * Theme effects for canvas rendering: backgrounds, grids and object surfaces
 * (radius, shadow, gradient, bevel, extrude, glass, organic wobble).
 * Pure helpers; the active theme comes from ./theme.
 */
import type { BackgroundToken, GridToken, SurfaceToken } from "@open-board/schema";
import type { Box, Vec } from "./camera";

/** Effects (shadows, bevels, extrusion) are skipped below this zoom. */
export const EFFECT_MIN_ZOOM = 0.3;

// ---------- colors ----------
type RGBA = [number, number, number, number];
export function parseColor(c: string): RGBA | null {
  const s = c.trim();
  if (s[0] === "#") {
    const h = s.slice(1);
    const full = h.length === 3 || h.length === 4 ? [...h].map((x) => x + x).join("") : h;
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(full)) return null;
    const n = parseInt(full.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1];
  }
  const m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (!m) return null;
  const p = m[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  if (p.length < 3 || p.some((v) => !Number.isFinite(v))) return null;
  return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
}
const css = ([r, g, b, a]: RGBA) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})`;

/** Mix a color toward white (amount > 0) or black (amount < 0). Unknown formats pass through. */
const shadeCache = new Map<string, string>();
export function shade(c: string, amount: number): string {
  if (!amount) return c;
  const key = `${c}|${amount}`;
  const hit = shadeCache.get(key);
  if (hit) return hit;
  const out = shadeRaw(c, amount);
  if (shadeCache.size > 4096) shadeCache.clear();
  shadeCache.set(key, out);
  return out;
}
function shadeRaw(c: string, amount: number): string {
  const v = parseColor(c);
  if (!v) return c;
  const t = amount > 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(amount));
  return css([v[0] + (t - v[0]) * k, v[1] + (t - v[1]) * k, v[2] + (t - v[2]) * k, v[3]]);
}

/** Same color with its alpha multiplied. */
export function withAlpha(c: string, alpha: number): string {
  const v = parseColor(c);
  return v ? css([v[0], v[1], v[2], v[3] * alpha]) : c;
}

export function luminance(c: string): number {
  const v = parseColor(c);
  if (!v) return 1;
  const l = v.slice(0, 3).map((x) => {
    const y = x / 255;
    return y <= 0.03928 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]!;
}

// ---------- background and grid (screen space) ----------
export function paintBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: BackgroundToken) {
  if (bg.kind === "solid") {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (bg.kind === "linear") {
    const a = (bg.angle * Math.PI) / 180;
    const cx = w / 2, cy = h / 2;
    const r = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    for (const [o, c] of bg.stops) g.addColorStop(Math.min(1, Math.max(0, o)), c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, w, h);
  const side = Math.max(w, h);
  for (const b of bg.blobs) {
    const x = b.x * w, y = b.y * h, r = Math.max(1, b.r * side);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, b.color);
    g.addColorStop(1, withAlpha(b.color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

let bgCache: { bg: BackgroundToken; w: number; h: number; canvas: HTMLCanvasElement } | null = null;
/**
 * Same as paintBackground, but gradient/blob backgrounds are drawn once to an
 * offscreen canvas (redrawn on resize or theme change) and blitted each frame.
 * `scale` is device pixels per CSS px.
 */
export function paintBackgroundCached(ctx: CanvasRenderingContext2D, w: number, h: number, bg: BackgroundToken, scale = 1) {
  if (bg.kind === "solid" || typeof document === "undefined") return paintBackground(ctx, w, h, bg);
  const pw = Math.max(1, Math.round(w * scale)), ph = Math.max(1, Math.round(h * scale));
  if (!bgCache || bgCache.bg !== bg || bgCache.w !== pw || bgCache.h !== ph) {
    const canvas = bgCache?.canvas ?? document.createElement("canvas");
    canvas.width = pw;
    canvas.height = ph;
    const c = canvas.getContext("2d");
    if (!c) return paintBackground(ctx, w, h, bg);
    c.setTransform(scale, 0, 0, scale, 0, 0);
    paintBackground(c, w, h, bg);
    bgCache = { bg, w: pw, h: ph, canvas };
  }
  ctx.drawImage(bgCache.canvas, 0, 0, w, h);
}

/** CSS `background` value for a background token (landing previews, picker swatches). */
export function backgroundCss(bg: BackgroundToken): string {
  if (bg.kind === "solid") return bg.color;
  if (bg.kind === "linear") return `linear-gradient(${bg.angle + 90}deg, ${bg.stops.map(([o, c]) => `${c} ${Math.round(o * 100)}%`).join(", ")})`;
  const blobs = bg.blobs.map((b) => `radial-gradient(circle at ${b.x * 100}% ${b.y * 100}%, ${b.color}, transparent ${Math.round(b.r * 140)}%)`);
  return [...blobs, bg.color].join(", ");
}

export function drawGrid(
  ctx: CanvasRenderingContext2D, cam: { x: number; y: number; z: number }, w: number, h: number, grid: GridToken, dpr = 1,
) {
  if (grid.kind === "none") return;
  let step = grid.size ?? 24;
  while (step * cam.z < 14) step *= 4;
  const s = step * cam.z;
  const ox = ((cam.x * cam.z) % s + s) % s;
  const oy = ((cam.y * cam.z) % s + s) % s;
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  ctx.fillStyle = grid.color;
  ctx.beginPath();
  if (grid.kind === "lines") {
    const t = 1 / dpr;
    for (let x = ox; x < w; x += s) ctx.rect(snap(x), 0, t, h);
    for (let y = oy; y < h; y += s) ctx.rect(0, snap(y), w, t);
  } else if (grid.kind === "ruled") {
    const t = Math.max(1, Math.round(dpr)) / dpr;
    for (let y = oy; y < h; y += s) ctx.rect(0, snap(y), w, t);
  } else {
    const size = Math.max(1, Math.round(Math.min(1.6, Math.max(1, cam.z * 1.2)) * dpr)) / dpr;
    for (let x = ox; x < w; x += s) {
      const sx = snap(x);
      for (let y = oy; y < h; y += s) ctx.rect(sx, snap(y), size, size);
    }
  }
  ctx.fill();
  if (grid.margin && grid.margin.x < w) {
    // Screen-fixed margin line (stays in view while panning, like a notebook's).
    ctx.fillStyle = grid.margin.color;
    ctx.fillRect(snap(grid.margin.x), 0, Math.max(1.5, 2 / dpr), h);
  }
}

// ---------- surfaces ----------
/** Small deterministic PRNG from a string seed (shape id), so wobble never jitters. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * Most points in a wobbly outline. Spacing grows for big shapes, so a huge sticky
 * costs the same per frame as a large one.
 */
export const MAX_RING_POINTS = 200;

/** Points around a box perimeter (corners inset by radius), for wobbly outlines. */
export function boxRing(b: Box, radius: number): Vec[] {
  const r = Math.min(radius, b.w / 2, b.h / 2);
  const { x, y, w, h } = b;
  const pts: Vec[] = [];
  let nx = Math.max(2, Math.round(w / 60));
  let ny = Math.max(2, Math.round(h / 60));
  // 2*(nx+ny) edge points + 4 corner points.
  const budget = (MAX_RING_POINTS - 4) / 2;
  if (nx + ny > budget) {
    const k = budget / (nx + ny);
    nx = Math.max(2, Math.floor(nx * k));
    ny = Math.max(2, Math.floor(ny * k));
  }
  for (let i = 0; i < nx; i++) pts.push({ x: x + r + ((w - 2 * r) * i) / nx, y });
  pts.push({ x: x + w - r * 0.3, y: y + r * 0.3 });
  for (let i = 0; i < ny; i++) pts.push({ x: x + w, y: y + r + ((h - 2 * r) * i) / ny });
  pts.push({ x: x + w - r * 0.3, y: y + h - r * 0.3 });
  for (let i = 0; i < nx; i++) pts.push({ x: x + w - r - ((w - 2 * r) * i) / nx, y: y + h });
  pts.push({ x: x + r * 0.3, y: y + h - r * 0.3 });
  for (let i = 0; i < ny; i++) pts.push({ x, y: y + h - r - ((h - 2 * r) * i) / ny });
  pts.push({ x: x + r * 0.3, y: y + r * 0.3 });
  return pts;
}

/** The jittered points a wobbly outline is drawn through (same seed, same points). */
function jitter(points: Vec[], amount: number, seed: string): Vec[] {
  const rnd = seeded(seed);
  return points.map((v) => ({ x: v.x + (rnd() * 2 - 1) * amount, y: v.y + (rnd() * 2 - 1) * amount }));
}

/**
 * The outline `wobblePath` draws, as a closed polygon (each curve sampled
 * `steps` times). Arrows attach to this so they touch the drawn edge.
 */
export function wobbleRing(points: Vec[], amount: number, seed: string, smooth = true, steps = 6): Vec[] {
  const p = jitter(points, amount, seed);
  const n = p.length;
  if (n < 3 || !smooth) return p;
  const mid = (a: Vec, b: Vec) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const out: Vec[] = [];
  let s = mid(p[n - 1]!, p[0]!);
  for (let i = 0; i < n; i++) {
    const c = p[i]!;
    const e = mid(c, p[(i + 1) % n]!);
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      out.push({ x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, y: u * u * s.y + 2 * u * t * c.y + t * t * e.y });
    }
    s = e;
  }
  return out;
}

/** Rounded-rectangle outline as a polygon (`steps` points per corner). */
export function roundedRectRing(b: Box, radius: number, steps = 6): Vec[] {
  const r = Math.min(radius, b.w / 2, b.h / 2);
  const corners: Array<[number, number, number]> = [
    [b.x + b.w - r, b.y + r, -Math.PI / 2],
    [b.x + b.w - r, b.y + b.h - r, 0],
    [b.x + r, b.y + b.h - r, Math.PI / 2],
    [b.x + r, b.y + r, Math.PI],
  ];
  const out: Vec[] = [];
  for (const [cx, cy, a0] of corners) {
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (k / steps) * (Math.PI / 2);
      out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  }
  return out;
}

/** The outline `rectSurfacePath` draws, or null when it is the plain box. */
export function rectSurfaceRing(b: Box, tok: SurfaceToken, seed: string): Vec[] | null {
  if (tok.wobble) return wobbleRing(boxRing(b, Math.max(tok.radius ?? 0, 12)), tok.wobble, seed);
  if (tok.radius) return roundedRectRing(b, tok.radius);
  return null;
}

/** Closed smooth curve through jittered points. */
export function wobblePath(points: Vec[], amount: number, seed: string, smooth = true): Path2D {
  const p = jitter(points, amount, seed);
  const path = new Path2D();
  const n = p.length;
  if (n < 3) return path;
  if (!smooth) {
    path.moveTo(p[0]!.x, p[0]!.y);
    for (let i = 1; i < n; i++) path.lineTo(p[i]!.x, p[i]!.y);
    path.closePath();
    return path;
  }
  const mid = (a: Vec, b: Vec) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const s = mid(p[n - 1]!, p[0]!);
  path.moveTo(s.x, s.y);
  for (let i = 0; i < n; i++) {
    const a = p[i]!;
    const m = mid(a, p[(i + 1) % n]!);
    path.quadraticCurveTo(a.x, a.y, m.x, m.y);
  }
  path.closePath();
  return path;
}

/**
 * Polygon with extra points along each edge, so wobble bends edges too. The step
 * widens on big polygons so the result stays near `maxPoints` (never fewer than
 * the input points).
 */
export function densify(points: Vec[], step = 50, maxPoints = MAX_RING_POINTS): Vec[] {
  let perimeter = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (Number.isFinite(perimeter) && perimeter / step > maxPoints) step = perimeter / maxPoints;
  const out: Vec[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

export function ellipseRing(b: Box, n = 16): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: b.x + b.w / 2 + (Math.cos(a) * b.w) / 2, y: b.y + b.h / 2 + (Math.sin(a) * b.h) / 2 });
  }
  return out;
}

/**
 * Wobbly outlines are rebuilt every frame otherwise. The key must hold every input
 * of the path (seed, box, wobble, shape kind/radius). Cleared wholesale when full.
 */
const pathCache = new Map<string, Path2D>();
const MAX_PATHS = 2000;
export function cachedPath(key: string, build: () => Path2D): Path2D {
  let p = pathCache.get(key);
  if (!p) {
    if (pathCache.size >= MAX_PATHS) pathCache.clear();
    p = build();
    pathCache.set(key, p);
  }
  return p;
}

/** Outline for a rectangular surface (sticky, frame, rectangle geo). */
export function rectSurfacePath(b: Box, tok: SurfaceToken, seed: string): Path2D {
  if (tok.wobble) {
    const r = Math.max(tok.radius ?? 0, 12);
    const wob = tok.wobble;
    return cachedPath(`rect|${seed}|${b.x}|${b.y}|${b.w}|${b.h}|${r}|${wob}`, () => wobblePath(boxRing(b, r), wob, seed));
  }
  const p = new Path2D();
  if (tok.radius) p.roundRect(b.x, b.y, b.w, b.h, Math.min(tok.radius, b.w / 2, b.h / 2));
  else p.rect(b.x, b.y, b.w, b.h);
  return p;
}

const pixelScale = (ctx: CanvasRenderingContext2D) => {
  const m = ctx.getTransform?.();
  return m ? Math.hypot(m.a, m.b) || 1 : 1;
};

/** True when the token draws anything beyond a flat fill. */
export const hasEffects = (t: SurfaceToken) => !!(t.shadow || t.gradient || t.bevel || t.extrude || t.glass);

/** Options for one surface fill. */
export interface SurfaceOpts {
  /** Allow the frosted backdrop blur (off while dragging many shapes). Default true. */
  frost?: boolean;
  /** Glass tint alpha override (1 for solid geo fills, which stay opaque). */
  alpha?: number;
}

/**
 * Fill a surface path with the theme's effects. Text and borders are drawn by
 * the caller afterwards. `zoom` gates the costly effects.
 */
export function fillSurface(
  ctx: CanvasRenderingContext2D, path: Path2D, box: Box, fill: string, tok: SurfaceToken, zoom: number, opts: SurfaceOpts = {},
) {
  if (tok.glass) return fillGlass(ctx, path, box, fill, tok, tok.glass, zoom, opts);
  const fx = zoom >= EFFECT_MIN_ZOOM;
  if (fx && tok.extrude && tok.extrude.depth > 0) {
    ctx.save();
    ctx.translate(tok.extrude.depth, tok.extrude.depth);
    ctx.fillStyle = shade(fill, -tok.extrude.darken);
    ctx.fill(path);
    ctx.restore();
  }
  ctx.save();
  if (fx && tok.shadow) {
    const k = pixelScale(ctx);
    ctx.shadowColor = tok.shadow.color;
    ctx.shadowBlur = tok.shadow.blur * k;
    ctx.shadowOffsetX = tok.shadow.x * k;
    ctx.shadowOffsetY = tok.shadow.y * k;
    if (!tok.shadow.blur) {
      // Hard offset shadow (classic sticky look): cheaper as a plain offset fill.
      ctx.shadowColor = "transparent";
      ctx.save();
      ctx.translate(tok.shadow.x, tok.shadow.y);
      ctx.fillStyle = tok.shadow.color;
      ctx.fill(path);
      ctx.restore();
    }
  }
  ctx.fillStyle = surfacePaint(ctx, box, fill, tok, fx);
  ctx.fill(path);
  ctx.restore();
  if (fx && tok.bevel && tok.bevel.width > 0) {
    const w = tok.bevel.width;
    ctx.save();
    ctx.clip(path);
    ctx.lineWidth = w * 2;
    ctx.translate(w, w);
    ctx.strokeStyle = tok.bevel.highlight;
    ctx.stroke(path);
    ctx.translate(-2 * w, -2 * w);
    ctx.strokeStyle = tok.bevel.shade;
    ctx.stroke(path);
    ctx.restore();
  }
}

function surfacePaint(ctx: CanvasRenderingContext2D, box: Box, fill: string, tok: SurfaceToken, fx: boolean): string | CanvasGradient {
  if (!tok.gradient || !fx) return fill;
  const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  g.addColorStop(0, shade(fill, tok.gradient.lighten));
  g.addColorStop(1, shade(fill, -tok.gradient.darken));
  return g;
}

// ---------- glass ----------
/** Backdrop blur (frost) is skipped below this zoom: glass is tint only. */
export const GLASS_BLUR_MIN_ZOOM = 0.5;
/** Smallest on-screen side (CSS px) that gets frosted. */
const GLASS_MIN_SCREEN = 24;
/** Largest side of the downsampled backdrop. */
const SCRATCH_MAX = 256;

let glassBudget = Infinity;
/** Start a frame: at most `budget` surfaces get the backdrop blur (the rest are tint only). */
export function beginGlassFrame(budget = 60) {
  glassBudget = budget;
}

/** Opaque color of `fill` at `alpha` over an opaque `backdrop` (what tinted glass reads as). */
export function glassOver(fill: string, alpha: number, backdrop: string): string {
  const f = parseColor(fill) ?? [255, 255, 255, 1];
  const b = parseColor(backdrop) ?? [255, 255, 255, 1];
  const a = Math.min(1, Math.max(0, f[3] * alpha));
  return css([f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a), 1]);
}

type Scratch = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
let scratch: [Scratch, Scratch] | null | undefined;
/** Two shared small canvases: the downsampled backdrop and a ping-pong buffer for the blur passes. */
function scratchCanvases() {
  if (scratch === undefined) {
    const make = (): Scratch | null => {
      const canvas = typeof document === "undefined" ? null : document.createElement("canvas");
      const c = canvas?.getContext?.("2d") ?? null;
      return canvas && c ? { canvas, ctx: c } : null;
    };
    const a = make(), b = make();
    scratch = a && b ? [a, b] : null;
  }
  return scratch;
}

/** 3-tap box blur of the top-left w x h pixels of `from` into `to`, along x (dx=1) or y (dy=1). */
function boxPass(from: Scratch, to: Scratch, w: number, h: number, dx: number, dy: number) {
  const c = to.ctx;
  c.globalCompositeOperation = "copy";
  c.globalAlpha = 1;
  c.drawImage(from.canvas, 0, 0, w, h, 0, 0, w, h);
  c.globalCompositeOperation = "source-over";
  // Running average: 1, then 1/2, then 1/3 gives equal weights.
  c.globalAlpha = 1 / 2;
  c.drawImage(from.canvas, 0, 0, w, h, -dx, -dy, w, h);
  c.globalAlpha = 1 / 3;
  c.drawImage(from.canvas, 0, 0, w, h, dx, dy, w, h);
}

/**
 * Blur what is already painted under `path`: sample the device-space bounds
 * (plus the blur radius), shrink to a small scratch canvas and stretch it back,
 * clipped to the path. Cheap fake blur that works everywhere (no ctx.filter).
 * Returns false when skipped.
 */
function frost(ctx: CanvasRenderingContext2D, path: Path2D, box: Box, blur: number): boolean {
  const m = ctx.getTransform?.();
  const src = ctx.canvas as HTMLCanvasElement | undefined;
  if (!m || !src || !(src.width > 0)) return false;
  const sc2 = scratchCanvases();
  if (!sc2) return false;
  const [sc, tmp] = sc2;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]] as const) {
    const dx = m.a * x + m.c * y + m.e, dy = m.b * x + m.d * y + m.f;
    minX = Math.min(minX, dx); maxX = Math.max(maxX, dx);
    minY = Math.min(minY, dy); maxY = Math.max(maxY, dy);
  }
  const k = Math.hypot(m.a, m.b) || 1;
  const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (Math.min(maxX - minX, maxY - minY) < GLASS_MIN_SCREEN * dpr) return false;
  const r = blur * k;
  const x0 = Math.max(0, Math.floor(minX - r)), y0 = Math.max(0, Math.floor(minY - r));
  const x1 = Math.min(src.width, Math.ceil(maxX + r)), y1 = Math.min(src.height, Math.ceil(maxY + r));
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return false;
  // One downsampled pixel per ~3/4 blur radius; capped so big surfaces stay cheap.
  const f = Math.max(2, r * 0.75, w / SCRATCH_MAX, h / SCRATCH_MAX);
  const sw = Math.max(1, Math.round(w / f)), sh = Math.max(1, Math.round(h / f));
  const s = sc.ctx;
  for (const c of sc2) {
    if (c.canvas.width < sw || c.canvas.height < sh) {
      c.canvas.width = Math.max(c.canvas.width, sw, 64);
      c.canvas.height = Math.max(c.canvas.height, sh, 64);
    }
    c.ctx.setTransform(1, 0, 0, 1, 0, 0);
    c.ctx.imageSmoothingEnabled = true;
    c.ctx.imageSmoothingQuality = "high";
  }
  s.globalAlpha = 1;
  s.globalCompositeOperation = "copy";
  s.drawImage(src, x0, y0, w, h, 0, 0, sw, sh);
  // Soften the small image so the stretched result has no visible steps.
  boxPass(sc, tmp, sw, sh, 1, 0);
  boxPass(tmp, sc, sw, sh, 0, 1);
  ctx.save();
  ctx.clip(path);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sc.canvas, 0, 0, sw, sh, x0, y0, w, h);
  ctx.restore();
  return true;
}

type GlassToken = NonNullable<SurfaceToken["glass"]>;
function fillGlass(
  ctx: CanvasRenderingContext2D, path: Path2D, box: Box, fill: string, tok: SurfaceToken, glass: GlassToken, zoom: number, opts: SurfaceOpts,
) {
  const fx = zoom >= EFFECT_MIN_ZOOM;
  const sh = tok.shadow;
  // 1. Shadow outside the glass only: inside it would grey the see-through body.
  if (fx && sh) {
    const k = pixelScale(ctx);
    const pad = Math.abs(sh.x) + Math.abs(sh.y) + sh.blur * 2 + 4;
    const outside = new Path2D();
    outside.rect(box.x - pad, box.y - pad, box.w + pad * 2, box.h + pad * 2);
    outside.addPath(path);
    ctx.save();
    ctx.clip(outside, "evenodd");
    ctx.shadowColor = sh.color;
    ctx.shadowBlur = sh.blur * k;
    ctx.shadowOffsetX = sh.x * k;
    ctx.shadowOffsetY = sh.y * k;
    ctx.fillStyle = "#000";
    ctx.fill(path);
    ctx.restore();
  }
  // 2. Frost: blur what is behind.
  const alpha = opts.alpha ?? glass.alpha;
  const blur = glass.blur ?? 0;
  if (alpha < 1 && blur > 0 && fx && opts.frost !== false && zoom >= GLASS_BLUR_MIN_ZOOM && glassBudget > 0) {
    if (frost(ctx, path, box, blur)) glassBudget--;
  }
  // 3. Tint.
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = surfacePaint(ctx, box, fill, tok, fx);
  ctx.fill(path);
  ctx.restore();
  if (!fx) return;
  // 4. Sheen: light falling on the top of the glass.
  const sheen = glass.sheen ?? 0;
  if (sheen > 0) {
    const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h * 0.45);
    g.addColorStop(0, `rgba(255, 255, 255, ${sheen})`);
    g.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.save();
    ctx.fillStyle = g;
    ctx.fill(path);
    ctx.restore();
  }
  // 5. Rim: a bright inner hairline, strongest on the top edge.
  ctx.save();
  ctx.clip(path);
  const rim = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  rim.addColorStop(0, glass.highlight);
  rim.addColorStop(1, withAlpha(glass.highlight, 0.4));
  ctx.lineWidth = 3 / zoom; // half is clipped away: 1.5 screen px inside
  ctx.strokeStyle = rim;
  ctx.stroke(path);
  ctx.restore();
}
