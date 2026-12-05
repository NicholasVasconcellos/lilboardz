/** Where the coach card goes (plan 11 §6.6). Pure. */
import type { Box } from "../engine/camera";

export type Side = "top" | "right" | "bottom" | "left" | "dock";

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Card position next to the anchor without covering it. Tries `prefer` sides in order
 * (default right, left, bottom, top); falls back to a dock at the top right. Narrow
 * screens always dock at the top, full width.
 */
export function placeCard(
  anchor: Box | null,
  card: { w: number; h: number },
  viewport: { w: number; h: number },
  opts: { prefer?: Side[]; gap?: number; margin?: number; narrow?: boolean; dockTop?: number } = {},
): { x: number; y: number; side: Side } {
  const gap = opts.gap ?? 14, margin = opts.margin ?? 12, dockTop = opts.dockTop ?? 64;
  if (opts.narrow ?? viewport.w < 640) return { x: 8, y: dockTop, side: "dock" };
  if (anchor) {
    const cx = anchor.x + anchor.w / 2 - card.w / 2, cy = anchor.y + anchor.h / 2 - card.h / 2;
    const clampX = (x: number) => Math.min(Math.max(x, margin), viewport.w - card.w - margin);
    const clampY = (y: number) => Math.min(Math.max(y, margin), viewport.h - card.h - margin);
    const at: Record<Exclude<Side, "dock">, { x: number; y: number }> = {
      right: { x: anchor.x + anchor.w + gap, y: clampY(cy) },
      left: { x: anchor.x - gap - card.w, y: clampY(cy) },
      bottom: { x: clampX(cx), y: anchor.y + anchor.h + gap },
      top: { x: clampX(cx), y: anchor.y - gap - card.h },
    };
    const sides = (opts.prefer ?? ["right", "left", "bottom", "top"]).filter((s): s is Exclude<Side, "dock"> => s !== "dock");
    for (const side of sides) {
      const p = at[side];
      const box = { x: p.x, y: p.y, w: card.w, h: card.h };
      const inside = box.x >= margin && box.y >= margin && box.x + box.w <= viewport.w - margin && box.y + box.h <= viewport.h - margin;
      if (inside && !overlaps(box, anchor)) return { ...p, side };
    }
  }
  return { x: Math.max(margin, viewport.w - card.w - margin), y: dockTop, side: "dock" };
}
