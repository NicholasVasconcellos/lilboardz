import type { Box } from "./camera";

export interface Guide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
}

const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];

/**
 * Snap a moving box to edges and centers of other boxes.
 * `threshold` is in page units (screen px / zoom).
 */
export function snapBox(moving: Box, others: readonly Box[], threshold: number): SnapResult {
  let bestX = { d: threshold + 1e-9, off: 0, at: NaN };
  let bestY = { d: threshold + 1e-9, off: 0, at: NaN };
  const mx = xs(moving);
  const my = ys(moving);
  for (const o of others) {
    for (const ox of xs(o)) for (const m of mx) {
      const d = Math.abs(ox - m);
      if (d < bestX.d) bestX = { d, off: ox - m, at: ox };
    }
    for (const oy of ys(o)) for (const m of my) {
      const d = Math.abs(oy - m);
      if (d < bestY.d) bestY = { d, off: oy - m, at: oy };
    }
  }
  const dx = Number.isNaN(bestX.at) ? 0 : bestX.off;
  const dy = Number.isNaN(bestY.at) ? 0 : bestY.off;
  const snapped = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h };
  const guides: Guide[] = [];
  if (!Number.isNaN(bestX.at)) {
    let y1 = snapped.y, y2 = snapped.y + snapped.h;
    for (const o of others) if (xs(o).some((v) => Math.abs(v - bestX.at) < 1e-6)) {
      y1 = Math.min(y1, o.y);
      y2 = Math.max(y2, o.y + o.h);
    }
    guides.push({ x1: bestX.at, y1, x2: bestX.at, y2 });
  }
  if (!Number.isNaN(bestY.at)) {
    let x1 = snapped.x, x2 = snapped.x + snapped.w;
    for (const o of others) if (ys(o).some((v) => Math.abs(v - bestY.at) < 1e-6)) {
      x1 = Math.min(x1, o.x);
      x2 = Math.max(x2, o.x + o.w);
    }
    guides.push({ x1, y1: bestY.at, x2, y2: bestY.at });
  }
  return { dx, dy, guides };
}
