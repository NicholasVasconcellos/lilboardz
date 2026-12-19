/**
 * Question timing on a player's device (plan 08, 5.1). Elapsed time and the countdown run on
 * the monotonic clock from the moment the question first appeared, so a wrong phone clock
 * changes nothing. Only a player who joined mid-question uses wall clocks (to know how much
 * time is left), and a reload continues from the stored first-seen wall time.
 */
export interface ClockDeps {
  /** Wall clock (Date.now). */
  wall(): number;
  /** Monotonic clock (performance.now). */
  mono(): number;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
}

export const defaultClockDeps = (): ClockDeps => ({
  wall: () => Date.now(),
  mono: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  storage: (() => {
    try {
      return typeof sessionStorage !== "undefined" ? sessionStorage : null;
    } catch {
      return null;
    }
  })(),
});

export interface QuizClock {
  /** mono() when the question appeared. */
  shownAt: number;
  /** mono() when answers lock on this device, or null without a limit. */
  deadline: number | null;
}

export const clockKey = (activityId: string, revision: number, openedAt: number) => `ob-quiz|${activityId}|${revision}|${openedAt}`;

/** Start (or resume after a reload) the clock for one open phase of a question. */
export function startQuizClock(
  o: { activityId: string; revision: number; openedAt: number; limitMs: number | null; late: boolean },
  d: ClockDeps = defaultClockDeps(),
): QuizClock {
  const key = clockKey(o.activityId, o.revision, o.openedAt);
  const now = d.mono();
  let stored: number | null = null;
  try {
    const v = d.storage?.getItem(key);
    const n = v === null || v === undefined ? NaN : Number(v);
    if (Number.isFinite(n)) stored = n;
  } catch {
    // storage blocked
  }
  const save = () => {
    try {
      d.storage?.setItem(key, String(d.wall()));
    } catch {
      // storage blocked or full
    }
  };
  if (stored !== null) {
    const shownAt = now - Math.max(0, d.wall() - stored);
    return { shownAt, deadline: o.limitMs === null ? null : shownAt + o.limitMs };
  }
  save();
  if (o.late && o.limitMs !== null) {
    const left = Math.max(0, Math.min(o.limitMs, o.openedAt + o.limitMs - d.wall()));
    return { shownAt: now, deadline: now + left };
  }
  return { shownAt: now, deadline: o.limitMs === null ? null : now + o.limitMs };
}

/** Whole ms since the question appeared (never negative). */
export const elapsedMs = (c: QuizClock, d: Pick<ClockDeps, "mono"> = defaultClockDeps()) => Math.max(0, Math.round(d.mono() - c.shownAt));

/** ms left, or null without a limit. */
export const remainingMs = (c: QuizClock, d: Pick<ClockDeps, "mono"> = defaultClockDeps()) =>
  c.deadline === null ? null : Math.max(0, c.deadline - d.mono());
