/**
 * PLACEHOLDER (the engine/host workstream owns the real file): QR matrix as one SVG path,
 * and the join URL. Error correction M (plan 01, 3.4). No innerHTML: callers render the
 * `d` string into an SVG <path>.
 */
import { correction, generate } from "lean-qr";

/** QR modules for `text` as an SVG path in module units (no quiet zone). */
export function qrPath(text: string): { size: number; d: string } {
  const code = generate(text, { minCorrectionLevel: correction.M });
  let d = "";
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) if (code.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
  }
  return { size: code.size, d };
}

/** `${origin}${BASE}join/#${engageId}`. */
export function joinUrl(engageId: string): string {
  return `${location.origin}${import.meta.env.BASE_URL ?? "/"}join/#${engageId}`;
}
