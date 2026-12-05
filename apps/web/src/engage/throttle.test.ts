import { afterEach, describe, expect, it, vi } from "vitest";
import { readThrottle } from "./throttle";

afterEach(() => vi.useRealTimers());

describe("readThrottle", () => {
  it("leading call, trailing after a quiet gap, and at most maxWait under a steady stream", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const t = readThrottle(fn, 250, 1000);
    t();
    expect(fn).toHaveBeenCalledTimes(1); // leading
    t();
    t();
    vi.advanceTimersByTime(249);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(2); // trailing once
    vi.advanceTimersByTime(1000);
    // A change every 100 ms never goes quiet: still read within 1 s.
    for (let i = 0; i < 25; i++) {
      t();
      vi.advanceTimersByTime(100);
    }
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(2 + 3);
    const n = fn.mock.calls.length;
    t.cancel();
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(n);
  });
});
