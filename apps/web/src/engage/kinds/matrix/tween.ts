/**
 * Board card marker tween (plan 07, 3.2): when the averages move, each marker glides from
 * where it is drawn now to its new spot over 300 ms (ease-out). New markers appear in place.
 * Positions are kept as fractions of the plot side, so a resize or zoom does not animate.
 * Off for reduced motion and exports (the caller passes `animate`).
 */
import type { Plot } from "./plot";

export const MARKER_TWEEN_MS = 300;

type Pos = { u: number; v: number };
interface State {
  key: string;
  start: number;
  from: Map<string, Pos>;
  last: Map<string, Pos>;
}

const states = new Map<string, State>();
const MAX_STATES = 200;
const ease = (t: number) => 1 - (1 - t) ** 3;

/** Markers to draw now (same objects' fields, moved), and whether another frame is needed. */
export function tweenMarkers<T extends { item: { id: string }; x: number; y: number }>(
  id: string | undefined,
  markers: T[],
  plot: Plot,
  now: number,
  animate: boolean,
): { markers: T[]; active: boolean } {
  if (!id || !animate || plot.side <= 0) {
    if (id) states.delete(id);
    return { markers, active: false };
  }
  const target = new Map(markers.map((m) => [m.item.id, { u: (m.x - plot.x) / plot.side, v: (m.y - plot.y) / plot.side }]));
  const key = [...target].map(([k, p]) => `${k}:${p.u.toFixed(4)},${p.v.toFixed(4)}`).join("|");
  let s = states.get(id);
  if (!s) {
    if (states.size >= MAX_STATES) states.delete(states.keys().next().value!);
    states.set(id, { key, start: now - MARKER_TWEEN_MS, from: target, last: target });
    return { markers, active: false };
  }
  if (s.key !== key) {
    s = { key, start: now, from: s.last, last: s.last };
    states.set(id, s);
  }
  const t = Math.min(1, Math.max(0, (now - s.start) / MARKER_TWEEN_MS));
  const e = ease(t);
  const last = new Map<string, Pos>();
  const out = markers.map((m) => {
    const to = target.get(m.item.id)!;
    const from = s.from.get(m.item.id) ?? to;
    const p = { u: from.u + (to.u - from.u) * e, v: from.v + (to.v - from.v) * e };
    last.set(m.item.id, p);
    return { ...m, x: plot.x + p.u * plot.side, y: plot.y + p.v * plot.side };
  });
  s.last = last;
  return { markers: out, active: t < 1 };
}

/** Forget all tween state (tests). */
export function resetMarkerTweens(): void {
  states.clear();
}
