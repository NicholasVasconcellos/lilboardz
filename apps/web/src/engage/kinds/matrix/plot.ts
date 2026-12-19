/**
 * Pure 2x2 matrix geometry shared by the board card and the join page: value <-> pixel
 * mapping (y grows upward), clamping, and fan-out of markers at the same spot.
 * No engine or DOM imports.
 */
// Leaf module: the theme library (index) would add every theme to the join page.
import { classic } from "@open-board/schema/themes/classic";
import { MATRIX_SCALE, type MatrixItem } from "@open-board/schema/engage/matrix";

/**
 * Item color, one fixed palette (classic) for the board card and the phones, so an item
 * has the same color everywhere whatever the board theme. The number still marks it too.
 */
export const itemColor = (c: MatrixItem["color"]) => classic.palette[c]?.solid ?? classic.palette.grey.solid;

export interface Plot {
  x: number;
  y: number;
  side: number;
}

/** Value (0..100 each) to pixel center. */
export function toPx(p: Plot, vx: number, vy: number): { x: number; y: number } {
  return { x: p.x + (vx / MATRIX_SCALE) * p.side, y: p.y + (1 - vy / MATRIX_SCALE) * p.side };
}

/** Integer 0..100. */
export const clampValue = (v: number) => (Number.isFinite(v) ? Math.min(MATRIX_SCALE, Math.max(0, Math.round(v))) : 0);

/** Pixel to values (integers, clamped). */
export function fromPx(p: Plot, px: number, py: number): { x: number; y: number } {
  if (p.side <= 0) return { x: 0, y: 0 };
  return { x: clampValue(((px - p.x) / p.side) * MATRIX_SCALE), y: clampValue((1 - (py - p.y) / p.side) * MATRIX_SCALE) };
}

/**
 * Markers closer than `near` px fan out on a circle of `radius` px, in input order
 * (deterministic), and stay inside the plot.
 */
export function fanOut<T extends { x: number; y: number }>(points: T[], plot: Plot, radius = 10, near = 4): T[] {
  const groups: number[][] = [];
  points.forEach((p, i) => {
    const g = groups.find((g) => Math.hypot(points[g[0]!]!.x - p.x, points[g[0]!]!.y - p.y) < near);
    if (g) g.push(i);
    else groups.push([i]);
  });
  const out = points.map((p) => ({ ...p }));
  for (const g of groups) {
    if (g.length < 2) continue;
    // Neighbours on the circle stay at least 2 * radius apart (capped for big groups).
    const r = Math.min(radius * 4, g.length > 2 ? radius / Math.sin(Math.PI / g.length) : radius);
    g.forEach((idx, k) => {
      const a = -Math.PI / 2 + (k / g.length) * Math.PI * 2;
      const o = out[idx]!;
      o.x = Math.min(plot.x + plot.side, Math.max(plot.x, o.x + Math.cos(a) * r));
      o.y = Math.min(plot.y + plot.side, Math.max(plot.y, o.y + Math.sin(a) * r));
    });
  }
  return out;
}

/** Black or white text on a hex background (WCAG relative luminance). */
export function readableOn(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#000000";
  const n = parseInt(m[1]!, 16);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  return l > 0.36 ? "#000000" : "#ffffff";
}
