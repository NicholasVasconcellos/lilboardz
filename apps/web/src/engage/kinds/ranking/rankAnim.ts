/**
 * Board card reorder tween (plan 06, 3.4). Per activity card, the displayed row position
 * (in row units) of each item id. A new order starts a 350 ms ease-out from the positions
 * shown right now, so a result arriving mid-animation does not jump. While a tween runs,
 * one animation frame is requested and the listeners (the editor's requestRender) are told.
 */
export const RANK_ANIM_MS = 350;
const STALE_MS = 10_000;

interface State {
  target: string[];
  from: Map<string, number>;
  start: number;
  seen: number;
}

const states = new Map<string, State>();
const listeners = new Set<() => void>();
let enabled = true;
let raf = 0;

/** Off with the "Reduce motion" pref or prefers-reduced-motion. */
export function setRankAnimEnabled(on: boolean) {
  enabled = on;
  if (!on) states.clear();
}

export function onRankAnimTick(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const ease = (t: number) => 1 - (1 - t) ** 3;
const indexes = (order: readonly string[]) => new Map(order.map((id, i) => [id, i]));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function at(st: State, now: number): Map<string, number> {
  const t = Math.max(0, Math.min(1, (now - st.start) / RANK_ANIM_MS));
  const e = ease(t);
  const out = new Map<string, number>();
  st.target.forEach((id, i) => {
    const f = st.from.get(id) ?? i;
    out.set(id, f + (i - f) * e);
  });
  return out;
}

function schedule() {
  if (raf || typeof requestAnimationFrame !== "function") return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    for (const l of [...listeners]) l();
  });
}

/** Displayed position (row index, may be fractional) per item id for a card. */
export function rankPositions(cardId: string, order: readonly string[], now: number, animate: boolean): Map<string, number> {
  for (const [k, s] of states) if (now - s.seen > STALE_MS) states.delete(k);
  if (!animate || !enabled) {
    states.delete(cardId);
    return indexes(order);
  }
  const st = states.get(cardId);
  if (!st) {
    // First sight: no tween.
    states.set(cardId, { target: [...order], from: indexes(order), start: -Infinity, seen: now });
    return indexes(order);
  }
  st.seen = now;
  if (!same(st.target, order)) {
    const cur = at(st, now);
    st.from = new Map(order.map((id, i) => [id, cur.get(id) ?? i]));
    st.target = [...order];
    st.start = now;
  }
  const pos = at(st, now);
  if (now - st.start < RANK_ANIM_MS) schedule();
  return pos;
}

/** Tests only. */
export function resetRankAnim() {
  states.clear();
  listeners.clear();
  enabled = true;
  if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
  raf = 0;
}
