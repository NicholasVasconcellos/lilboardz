/**
 * Pan and zoom math for the pin stage (plan 11, 5.3). Pure. The picture fills a W x H stage at
 * scale 1; a screen point p (stage px) shows picture point q (stage px at scale 1) by p = t + s * q.
 */
export const MIN_SCALE = 1;
export const MAX_SCALE = 5;

export interface View {
  s: number;
  tx: number;
  ty: number;
}
export const IDENTITY: View = { s: 1, tx: 0, ty: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keep the picture covering the stage. At scale 1 the offset is 0. */
export function clampView(v: View, w: number, h: number): View {
  const s = clamp(v.s, MIN_SCALE, MAX_SCALE);
  return { s, tx: clamp(v.tx, w - s * w, 0), ty: clamp(v.ty, h - s * h, 0) };
}

/** Zoom by `factor` keeping the stage point (px, py) fixed. */
export function zoomAt(v: View, factor: number, px: number, py: number, w: number, h: number): View {
  const s = clamp(v.s * factor, MIN_SCALE, MAX_SCALE);
  const qx = (px - v.tx) / v.s, qy = (py - v.ty) / v.s;
  return clampView({ s, tx: px - s * qx, ty: py - s * qy }, w, h);
}

export function panBy(v: View, dx: number, dy: number, w: number, h: number): View {
  return clampView({ ...v, tx: v.tx + dx, ty: v.ty + dy }, w, h);
}

/** Stage point to picture fractions (clamped to 0..1). */
export function toPicture(v: View, px: number, py: number, w: number, h: number): { x: number; y: number } {
  return { x: clamp((px - v.tx) / v.s / w, 0, 1), y: clamp((py - v.ty) / v.s / h, 0, 1) };
}

/** Picture fractions to a stage point. */
export function toScreen(v: View, x: number, y: number, w: number, h: number): { x: number; y: number } {
  return { x: v.tx + v.s * x * w, y: v.ty + v.s * y * h };
}
