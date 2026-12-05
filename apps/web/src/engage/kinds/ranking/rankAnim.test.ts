import { afterEach, describe, expect, it, vi } from "vitest";
import { onRankAnimTick, RANK_ANIM_MS, rankPositions, resetRankAnim, setRankAnimEnabled } from "./rankAnim";

afterEach(() => {
  resetRankAnim();
  vi.unstubAllGlobals();
});
const obj = (m: Map<string, number>) => Object.fromEntries(m);

describe("rankAnim", () => {
  it("first sight: no tween; change: starts from old positions and ends at the target", () => {
    expect(obj(rankPositions("c1", ["a", "b"], 0, true))).toEqual({ a: 0, b: 1 });
    expect(obj(rankPositions("c1", ["b", "a"], 1000, true))).toEqual({ b: 1, a: 0 });
    const mid = rankPositions("c1", ["b", "a"], 1000 + RANK_ANIM_MS / 2, true);
    expect(mid.get("b")!).toBeGreaterThan(0);
    expect(mid.get("b")!).toBeLessThan(1);
    expect(obj(rankPositions("c1", ["b", "a"], 1000 + RANK_ANIM_MS, true))).toEqual({ b: 0, a: 1 });
  });
  it("a change mid-tween starts from the current offsets", () => {
    rankPositions("c1", ["a", "b"], 0, true);
    rankPositions("c1", ["b", "a"], 1000, true);
    const cur = rankPositions("c1", ["b", "a"], 1100, true).get("a")!;
    expect(rankPositions("c1", ["a", "b"], 1100, true).get("a")).toBeCloseTo(cur);
  });
  it("disabled or not animating: always the final positions", () => {
    setRankAnimEnabled(false);
    rankPositions("c1", ["a", "b"], 0, true);
    expect(obj(rankPositions("c1", ["b", "a"], 10, true))).toEqual({ b: 0, a: 1 });
    setRankAnimEnabled(true);
    expect(obj(rankPositions("c2", ["b", "a"], 10, false))).toEqual({ b: 0, a: 1 });
  });
  it("tick listener runs only while a tween runs; stale cards are pruned", () => {
    const frames: Array<() => void> = [];
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => (frames.push(f), frames.length));
    const tick = vi.fn();
    onRankAnimTick(tick);
    rankPositions("c1", ["a", "b"], 0, true);
    expect(frames).toHaveLength(0);
    rankPositions("c1", ["b", "a"], 100, true);
    expect(frames).toHaveLength(1);
    frames.shift()!();
    expect(tick).toHaveBeenCalledOnce();
    rankPositions("c1", ["b", "a"], 100 + RANK_ANIM_MS, true);
    expect(frames).toHaveLength(0);
    // c1 unseen for over 10 s: first sight again (no tween).
    rankPositions("c9", ["x"], 20_000, true);
    expect(obj(rankPositions("c1", ["a", "b"], 20_001, true))).toEqual({ a: 0, b: 1 });
    expect(frames).toHaveLength(0);
  });
});
