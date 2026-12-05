/**
 * Word cloud tweens (plan 04, 4.5): per card, words glide from their last painted pose to the
 * new layout (400 ms, ease-out); new words fade in from 90% size; removed words fade out (200 ms).
 * Poses are in the layout's virtual units. Off for reduced motion and exports.
 */
import type { CloudItem, CloudLayout } from "@open-board/schema/engage";

export const TWEEN_MS = 400;
export const FADE_OUT_MS = 200;

export interface Pose {
  item: CloudItem;
  /** Box center and font in virtual units. */
  cx: number;
  cy: number;
  font: number;
  alpha: number;
}

interface State {
  target: CloudLayout;
  start: number;
  from: Map<string, Pose>;
  leaving: Pose[];
  last: Map<string, Pose>;
}

const states = new Map<string, State>();
const MAX_STATES = 200;

const rest = (item: CloudItem): Pose => ({ item, cx: item.x + item.w / 2, cy: item.y + item.h / 2, font: item.font, alpha: 1 });
const ease = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Poses to paint now, and whether another frame is needed. */
export function tweenPoses(id: string | undefined, layout: CloudLayout, now: number, animate: boolean): { poses: Pose[]; active: boolean } {
  if (!id || !animate) {
    if (id) states.delete(id);
    return { poses: layout.items.map(rest), active: false };
  }
  let s = states.get(id);
  if (!s) {
    if (states.size >= MAX_STATES) states.delete(states.keys().next().value!);
    const last = new Map(layout.items.map((i) => [i.key, rest(i)]));
    states.set(id, { target: layout, start: now - TWEEN_MS, from: last, leaving: [], last });
    return { poses: [...last.values()], active: false };
  }
  if (s.target !== layout) {
    const keys = new Set(layout.items.map((i) => i.key));
    // Words still fading out from the previous change keep fading from where they are.
    const fading = Math.max(0, 1 - (now - s.start) / FADE_OUT_MS);
    const still = fading > 0 ? s.leaving.map((p) => ({ ...p, alpha: p.alpha * fading })) : [];
    s = {
      target: layout,
      start: now,
      from: s.last,
      leaving: [...s.last.values(), ...still].filter((p) => !keys.has(p.item.key)),
      last: s.last,
    };
    states.set(id, s);
  }
  const t = Math.min(1, Math.max(0, (now - s.start) / TWEEN_MS));
  const e = ease(t);
  const poses: Pose[] = [];
  const last = new Map<string, Pose>();
  for (const item of layout.items) {
    const to = rest(item);
    const from = s.from.get(item.key) ?? { ...to, font: to.font * 0.9, alpha: 0 };
    const p: Pose = { item, cx: lerp(from.cx, to.cx, e), cy: lerp(from.cy, to.cy, e), font: lerp(from.font, to.font, e), alpha: lerp(from.alpha, 1, e) };
    poses.push(p);
    last.set(item.key, p);
  }
  const fade = Math.max(0, 1 - (now - s.start) / FADE_OUT_MS);
  if (fade > 0) for (const p of s.leaving) poses.push({ ...p, alpha: p.alpha * fade });
  s.last = last;
  return { poses, active: t < 1 };
}

/** Forget a card's tween state (tests). */
export function resetTweens(): void {
  states.clear();
}
