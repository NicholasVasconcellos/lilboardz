/** Camera math. screen = (page + (x, y)) * z ; page = screen / z - (x, y). */
export interface Camera {
  x: number;
  y: number;
  z: number;
}
export interface Vec {
  x: number;
  y: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 1, 2, 4];

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function screenToPage(c: Camera, p: Vec): Vec {
  return { x: p.x / c.z - c.x, y: p.y / c.z - c.y };
}

export function pageToScreen(c: Camera, p: Vec): Vec {
  return { x: (p.x + c.x) * c.z, y: (p.y + c.y) * c.z };
}

/** Zoom to `z`, keeping the page point under screen point `s` fixed. */
export function zoomAt(c: Camera, s: Vec, z: number): Camera {
  const nz = clampZoom(z);
  const p = screenToPage(c, s);
  return { x: s.x / nz - p.x, y: s.y / nz - p.y, z: nz };
}

/** Pan by a screen-space delta. */
export function panBy(c: Camera, dx: number, dy: number): Camera {
  return { x: c.x + dx / c.z, y: c.y + dy / c.z, z: c.z };
}

/** The visible page-space rectangle for a viewport of w x h screen px. */
export function viewportBounds(c: Camera, w: number, h: number): Box {
  return { x: -c.x, y: -c.y, w: w / c.z, h: h / c.z };
}

/** Camera that fits `b` into a w x h viewport with `pad` screen px. Never zooms past 100%. */
export function fitBounds(b: Box, w: number, h: number, pad = 96, maxZ = 1): Camera {
  const aw = Math.max(1, w - pad * 2);
  const ah = Math.max(1, h - pad * 2);
  const z = clampZoom(Math.min(maxZ, aw / Math.max(b.w, 1), ah / Math.max(b.h, 1)));
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return { x: w / 2 / z - cx, y: h / 2 / z - cy, z };
}

/** Wheel delta -> multiplicative zoom factor, clamped to about 10% per event. */
export function wheelZoomFactor(deltaY: number): number {
  const f = Math.exp(-deltaY * 0.01);
  return Math.min(1.1, Math.max(1 / 1.1, f));
}

export function nextZoomStep(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z + 1e-6) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-6) ?? MIN_ZOOM;
}
