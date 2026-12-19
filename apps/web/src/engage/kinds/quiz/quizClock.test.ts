import { describe, expect, it } from "vitest";
import { clockKey, elapsedMs, remainingMs, startQuizClock, type ClockDeps } from "./quizClock";

function deps(wall: number, mono = 1000) {
  const store = new Map<string, string>();
  const d: ClockDeps & { w: number; m: number } = {
    w: wall, m: mono,
    wall: () => d.w,
    mono: () => d.m,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
  };
  return d;
}
const q = { activityId: "shape:a", revision: 0, openedAt: 50_000, limitMs: 20_000, late: false };

describe("quizClock", () => {
  it("elapsed uses the monotonic clock; a wall-clock jump changes nothing", () => {
    const d = deps(50_100);
    const c = startQuizClock(q, d);
    d.m += 3000;
    d.w += 10 * 60_000; // phone clock jumps 10 minutes
    expect(elapsedMs(c, d)).toBe(3000);
    expect(remainingMs(c, d)).toBe(17_000);
  });
  it("a phone clock 10 minutes off still counts 20 s when it saw the question open", () => {
    const d = deps(50_100 + 600_000);
    const c = startQuizClock(q, d);
    expect(remainingMs(c, d)).toBe(20_000);
  });
  it("reload continues the countdown; a new revision or open starts over", () => {
    const d = deps(50_100);
    startQuizClock(q, d);
    d.m = 5; // new page: monotonic clock restarted
    d.w += 4000;
    const c = startQuizClock(q, d);
    expect(remainingMs(c, d)).toBe(16_000);
    expect(remainingMs(startQuizClock({ ...q, revision: 1 }, d), d)).toBe(20_000);
    expect(clockKey("a", 1, 2)).not.toBe(clockKey("a", 1, 3));
  });
  it("joining mid-question uses the host's open time, clamped to 0..limit", () => {
    const d = deps(58_000);
    expect(remainingMs(startQuizClock({ ...q, late: true }, d), d)).toBe(12_000);
    const d2 = deps(90_000);
    expect(remainingMs(startQuizClock({ ...q, late: true }, d2), d2)).toBe(0);
    const d3 = deps(10_000);
    expect(remainingMs(startQuizClock({ ...q, late: true }, d3), d3)).toBe(20_000);
  });
  it("no limit: no deadline", () => {
    const d = deps(1);
    expect(remainingMs(startQuizClock({ ...q, limitMs: null }, d), d)).toBeNull();
  });
});
