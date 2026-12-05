/**
 * Decoded images for icon shapes. Stored SVG (already sanitized, see @open-board/schema svg.ts)
 * is drawn through an <img> with a data: URL, so it can never run script or load anything.
 */
import { svgDataUrl, tintSvg, type ShapeOf } from "@open-board/schema";
import { PALETTE, swatch } from "./theme";

const MAX_CACHED = 600;
const cache = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();

/** Called when an image finishes loading (the editor re-renders). */
export function onIconLoaded(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function iconColor(s: ShapeOf<"icon">): string {
  return swatch(s.props.color).solid;
}

function key(svg: string, color: string) {
  return svg.includes("currentColor") || svg.includes("currentcolor") ? `${color}\u0000${svg}` : svg;
}

/** The decoded image, or null while it loads (or if it failed). */
export function iconImage(svg: string, color: string): HTMLImageElement | null {
  const k = key(svg, color);
  let img = cache.get(k);
  if (img) {
    // LRU: move to the end.
    cache.delete(k);
    cache.set(k, img);
  } else {
    if (typeof Image === "undefined") return null;
    img = new Image();
    img.decoding = "async";
    img.onload = () => listeners.forEach((l) => l());
    img.src = svgDataUrl(tintSvg(svg, color));
    cache.set(k, img);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Wait until every icon in the list can be drawn (for PNG export). */
export async function preloadIcons(shapes: Iterable<{ type: string }>): Promise<void> {
  const waits: Array<Promise<unknown>> = [];
  for (const s of shapes) {
    if (s.type !== "icon") continue;
    const i = s as ShapeOf<"icon">;
    iconImage(i.props.svg, iconColor(i));
    const img = cache.get(key(i.props.svg, iconColor(i)));
    if (img && !img.complete) waits.push(img.decode().catch(() => undefined));
  }
  await Promise.all(waits);
}
