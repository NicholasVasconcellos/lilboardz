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
  } else {
    const size = Math.max(1, Math.round(Math.min(1.6, Math.max(1, cam.z * 1.2)) * dpr)) / dpr;
    for (let x = ox; x < w; x += s) {
      const sx = snap(x);
      for (let y = oy; y < h; y += s) ctx.rect(sx, snap(y), size, size);
    }
  }
  ctx.fill();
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

/** Closed smooth curve through jittered points. */
export function wobblePath(points: Vec[], amount: number, seed: string, smooth = true): Path2D {
  const rnd = seeded(seed);
  const p = points.map((v) => ({ x: v.x + (rnd() * 2 - 1) * amount, y: v.y + (rnd() * 2 - 1) * amount }));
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

/**
 * Fill a surface path with the theme's effects. Text and borders are drawn by
 * the caller afterwards. `zoom` gates the costly effects.
 */
export function fillSurface(ctx: CanvasRenderingContext2D, path: Path2D, box: Box, fill: string, tok: SurfaceToken, zoom: number) {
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
    if (!tok.shadow.blur && !tok.glass) {
      // Hard offset shadow (classic sticky look): cheaper as a plain offset fill.
      ctx.shadowColor = "transparent";
      ctx.save();
      ctx.translate(tok.shadow.x, tok.shadow.y);
      ctx.fillStyle = tok.shadow.color;
      ctx.fill(path);
      ctx.restore();
    }
  }
  let paint: string | CanvasGradient = fill;
  if (tok.gradient && fx) {
    const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
    g.addColorStop(0, shade(fill, tok.gradient.lighten));
    g.addColorStop(1, shade(fill, -tok.gradient.darken));
    paint = g;
  }
  if (tok.glass) ctx.globalAlpha *= tok.glass.alpha;
  ctx.fillStyle = paint;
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
  if (tok.glass) {
    ctx.save();
    ctx.clip(path);
    ctx.lineWidth = 2 / zoom;
    ctx.strokeStyle = tok.glass.highlight;
    ctx.stroke(path);
    ctx.restore();
  }
}
