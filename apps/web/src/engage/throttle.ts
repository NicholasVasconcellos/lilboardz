/**
 * Re-read throttle for live lists on phones (Q&A list, background badges): the first change
 * shows at once, a burst is read once it goes quiet for `wait`, and a steady stream of changes
 * is still read at least every `maxWait`.
 */
export interface Throttled {
  (): void;
  cancel(): void;
}

export function readThrottle(fn: () => void, wait = 250, maxWait = 1000): Throttled {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  let first = 0;
  const run = () => {
    timer = undefined;
    last = Date.now();
    fn();
  };
  const call = () => {
    const now = Date.now();
    if (timer === undefined) {
      if (now - last >= wait) return run();
      first = now;
    }
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(wait, first + maxWait - now)));
  };
  call.cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return call;
}
