/**
 * Redraw hook for card drawers with animation (plan 04 tweens). A drawer calls
 * `requestCardFrame()` while it animates; the board editor listens and renders another frame.
 */
const listeners = new Set<() => void>();

export function requestCardFrame(): void {
  listeners.forEach((l) => l());
}

export function onCardFrame(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** True when the user asked for reduced motion (false outside a browser). */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
