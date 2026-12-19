import { describe, expect, it } from "vitest";
import type { FlowOrder } from "@open-board/schema";
import { FLOW, FlowPlayer } from "./flowPlay";

const hop = (arrow: string, from: string, to: string) => ({ arrow, from, to });
/** A -> B -> C -> D: 4 steps. */
const ORDER: FlowOrder = {
  start: ["A"],
  truncated: false,
  steps: [
    { nodes: ["A"], arrows: [], backArrows: [], deadEnds: [] },
    { nodes: ["B"], arrows: [hop("a1", "A", "B")], backArrows: [], deadEnds: [] },
    { nodes: ["C"], arrows: [hop("a2", "B", "C")], backArrows: [], deadEnds: [] },
    { nodes: ["D"], arrows: [hop("a3", "C", "D")], backArrows: [hop("a4", "D", "A")], deadEnds: [] },
  ],
};

/** Run the clock in 16 ms frames from `from` to `to`; returns the last tick time. */
function run(p: FlowPlayer, from: number, to: number, cb?: (now: number, r: ReturnType<FlowPlayer["tick"]>) => void): number {
  let now = from;
  while (now < to) {
    now = Math.min(to, now + 16);
    const r = p.tick(now);
    cb?.(now, r);
  }
  return now;
}

describe("FlowPlayer", () => {
  it("setOrder swaps the order, clamps the step and refreshes what is lit", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    p.stepBy(1);
    p.stepBy(1);
    p.stepBy(1);
    expect(p.step).toBe(3);
    expect(p.lit().nodes.has("D")).toBe(true);
    p.setOrder({ ...ORDER, steps: ORDER.steps.slice(0, 2) });
    expect(p.total).toBe(2);
    expect(p.step).toBe(1);
    expect([...p.lit().nodes]).toEqual(["A", "B"]);
    expect(p.frame().travel).toBe(1);
    // A longer order keeps the step where it was.
    p.setOrder(ORDER);
    expect(p.step).toBe(1);
    expect(p.total).toBe(4);
  });

  it("tick advances steps on the 400 / 900 ms timeline at 1x; 2x halves it, 0.5x doubles it", () => {
    const stepAt = (speed: 0.5 | 1 | 2, ms: number) => {
      const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
      p.setSpeed(speed);
      run(p, 0, ms);
      return p.step;
    };
    expect(stepAt(1, 390)).toBe(0);
    expect(stepAt(1, 410)).toBe(1);
    expect(stepAt(1, 1290)).toBe(1);
    expect(stepAt(1, 1310)).toBe(2);
    expect(stepAt(2, 210)).toBe(1);
    expect(stepAt(2, 640)).toBe(1);
    expect(stepAt(2, 670)).toBe(2);
    expect(stepAt(0.5, 790)).toBe(0);
    expect(stepAt(0.5, 810)).toBe(1);
  });

  it("frame: travel then pulse within a step", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    run(p, 0, 200);
    expect(p.frame()).toMatchObject({ step: 0, travel: 1 });
    expect(p.frame().pulse).toBeCloseTo(0.5, 1);
    run(p, 200, 400 + 300);
    const f = p.frame();
    expect(f.step).toBe(1);
    expect(f.travel).toBeCloseTo(0.5, 1);
    expect(f.pulse).toBe(0);
    run(p, 700, 400 + 750);
    expect(p.frame().travel).toBe(1);
    expect(p.frame().pulse).toBeCloseTo(0.5, 1);
  });

  it("dt is clamped (a 10 s gap advances at most 100 ms)", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    p.tick(10_000);
    expect(p.step).toBe(0);
    expect(p.frame().pulse).toBeCloseTo(100 / FLOW.PULSE_MS);
  });

  it("pause freezes; toggle resumes without a jump", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    run(p, 0, 200);
    p.pause();
    expect(p.tick(5000)).toEqual({ stepChanged: false, changed: false, finished: false });
    const before = p.frame().pulse;
    p.toggle(5000);
    p.tick(5016);
    expect(p.frame().pulse).toBeCloseTo(before + 16 / FLOW.PULSE_MS);
  });

  it("stepBy pauses, clamps at both ends and shows the step complete", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    p.stepBy(-1);
    expect(p.step).toBe(0);
    expect(p.playing).toBe(false);
    p.stepBy(1);
    expect(p.frame()).toMatchObject({ step: 1, travel: 1, pulse: 1, alpha: 1 });
    for (let i = 0; i < 10; i++) p.stepBy(1);
    expect(p.step).toBe(3);
  });

  it("end: hold, fade, then finished; paused at the end never finishes", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    const total = 400 + 3 * 900;
    let finishedAt = -1;
    run(p, 0, total + 3000, (now, r) => {
      if (r.finished && finishedAt < 0) finishedAt = now;
    });
    expect(finishedAt).toBeGreaterThanOrEqual(total + FLOW.END_HOLD_MS + FLOW.FADE_MS - 32);
    expect(finishedAt).toBeLessThanOrEqual(total + FLOW.END_HOLD_MS + FLOW.FADE_MS + 32);

    const q = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    run(q, 0, total + 100);
    q.pause();
    let fin = false;
    run(q, total + 100, total + 10_000, (_n, r) => (fin ||= r.finished));
    expect(fin).toBe(false);
  });

  it("fade lowers alpha", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    const t = 400 + 3 * 900 + FLOW.END_HOLD_MS + FLOW.FADE_MS / 2;
    run(p, 0, t);
    expect(p.frame().alpha).toBeGreaterThan(0);
    expect(p.frame().alpha).toBeLessThan(1);
  });

  it("loop restarts at step 0 after the hold", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    p.loop = true;
    let restarted = false;
    run(p, 0, 400 + 3 * 900 + FLOW.END_HOLD_MS + 50, (_n, r) => {
      if (r.stepChanged && p.step === 0) restarted = true;
      expect(r.finished).toBe(false);
    });
    expect(restarted).toBe(true);
  });

  it("play at the end restarts", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    p.stepBy(1); p.stepBy(1);
    expect(p.atEnd()).toBe(false);
    p.stepBy(1);
    expect(p.atEnd()).toBe(true);
    p.play(0);
    expect(p.atEnd()).toBe(false);
    expect(p.step).toBe(0);
    expect(p.playing).toBe(true);
  });

  it("reduced: travel and pulse are always 1, steps last 1000 ms, no fade", () => {
    const p = new FlowPlayer(ORDER, { reduced: true, now: 0 });
    expect(p.frame()).toMatchObject({ travel: 1, pulse: 1 });
    run(p, 0, 990);
    expect(p.step).toBe(0);
    run(p, 990, 1010);
    expect(p.step).toBe(1);
    expect(p.frame()).toMatchObject({ travel: 1, pulse: 1 });
    let finishedAt = -1;
    run(p, 1010, 10_000, (now, r) => {
      if (r.finished && finishedAt < 0) finishedAt = now;
    });
    expect(finishedAt).toBeLessThanOrEqual(4000 + FLOW.END_HOLD_MS + 32);
  });

  it("reduced: idleMs says how long nothing changes; a tick with that maxDt lands on the next step", () => {
    const p = new FlowPlayer(ORDER, { reduced: true, now: 0 });
    expect(p.idleMs()).toBe(FLOW.REDUCED_STEP_MS);
    p.tick(300);
    expect(p.idleMs()).toBe(FLOW.REDUCED_STEP_MS - 100); // default clamp: 100 ms
    const wait = p.idleMs();
    expect(p.tick(300 + wait, wait).stepChanged).toBe(true);
    expect(p.step).toBe(1);
    p.setSpeed(2);
    expect(p.idleMs()).toBe(FLOW.REDUCED_STEP_MS / 2);
    p.pause();
    expect(p.idleMs()).toBe(0);
    expect(new FlowPlayer(ORDER, { reduced: false, now: 0 }).idleMs()).toBe(0);
  });

  it("lit() grows by step and shrinks on step back", () => {
    const p = new FlowPlayer(ORDER, { reduced: false, now: 0 });
    expect([...p.lit().nodes]).toEqual(["A"]);
    p.stepBy(1); p.stepBy(1); p.stepBy(1);
    expect([...p.lit().nodes]).toEqual(["A", "B", "C", "D"]);
    expect([...p.lit().arrows].sort()).toEqual(["a1", "a2", "a3", "a4"]);
    p.stepBy(-1);
    expect([...p.lit().nodes]).toEqual(["A", "B", "C"]);
    expect(p.current().nodes).toEqual(["C"]);
  });
});
