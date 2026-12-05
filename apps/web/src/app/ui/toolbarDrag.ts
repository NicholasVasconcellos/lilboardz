/**
 * Motion helpers for customizing the bottom toolbar: drop-slot maths and FLIP animations.
 */
import { prefs } from "../prefs/prefs";

/** Spring-ish ease with a little overshoot. */
export const SPRING = "cubic-bezier(.34,1.56,.64,1)";

/** Slot the dragged item lands in: how many other items sit left of its centre. */
export function targetIndex(centerX: number, mids: readonly number[]): number {
  let n = 0;
  for (const m of mids) if (m < centerX) n++;
  return n;
}

/**
 * Shift for the item at visible index `k` while the item at `from` is dragged to `to`
 * (`to` null = it's leaving the bar). In units of the dragged item's width.
 */
export function slideFor(k: number, from: number | null, to: number | null): number {
  if (from === null) return to !== null && k >= to ? 1 : 0; // coming in from the tray
  if (k === from) return 0;
  if (to === null) return k > from ? -1 : 0;
  if (from < k && k <= to) return -1;
  if (to <= k && k < from) return 1;
  return 0;
}

export function motionOff(): boolean {
  if (prefs.get().reducedMotion) return true;
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const ATTR = "data-tb-id";

function rectsIn(root: HTMLElement) {
  const m = new Map<string, DOMRect>();
  root.querySelectorAll<HTMLElement>(`[${ATTR}]`).forEach((el) => m.set(el.getAttribute(ATTR)!, el.getBoundingClientRect()));
  return m;
}

/**
 * FLIP: note where every item is drawn now (drag transforms included), run `mutate`
 * (which must commit the DOM synchronously), clear drag transforms, then glide each
 * item from its old spot to its new one. New items pop in.
 */
export function flip(root: HTMLElement | null, mutate: () => void, lifted?: string) {
  if (!root) return mutate();
  const before = rectsIn(root);
  mutate();
  root.querySelectorAll<HTMLElement>(`[${ATTR}]`).forEach((el) => {
    el.style.transition = "none";
    el.style.transform = "";
    el.classList.remove("is-dragging", "is-leaving");
  });
  requestAnimationFrame(() => root.querySelectorAll<HTMLElement>(`[${ATTR}]`).forEach((el) => (el.style.transition = "")));
  if (motionOff()) return;
  root.querySelectorAll<HTMLElement>(`[${ATTR}]`).forEach((el) => {
    const id = el.getAttribute(ATTR)!;
    const a = before.get(id);
    const b = el.getBoundingClientRect();
    if (!a) {
      el.animate([{ transform: "scale(.4)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: SPRING });
      return;
    }
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const s = b.width ? a.width / b.width : 1;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.01) return;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: "none" }],
      { duration: id === lifted ? 340 : 260, easing: SPRING },
    );
  });
}
