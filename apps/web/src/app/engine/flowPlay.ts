/**
 * Flow play-through clock: which step is showing and how far its animation is.
 * Pure: no DOM, time is passed in. The editor ticks it once per animation frame.
 */
import type { FlowOrder, FlowStep } from "@open-board/schema";

export type FlowSpeed = 0.5 | 1 | 2;
export const FLOW = {
  PULSE_MS: 400,
  TRAVEL_MS: 600,
  DWELL_MS: 300,
  REDUCED_STEP_MS: 1000,
  END_HOLD_MS: 1500,
  FADE_MS: 300,
  MAX_DT_MS: 100,
} as const;

/** travel/pulse 0..1 for the current step; alpha 1..0 during the end fade. */
export interface FlowFrame { step: number; travel: number; pulse: number; alpha: number }
export interface FlowTick { stepChanged: boolean; changed: boolean; finished: boolean }

type Phase = "step" | "hold" | "fade" | "done";

export class FlowPlayer {
  private _order: FlowOrder;
  playing = true;
  speed: FlowSpeed = 1;
  loop = false;
  reduced: boolean;
  private idx = 0;
  /** ms into the current phase (scaled by speed). */
  private t = 0;
  private phase: Phase = "step";
  private last: number;
  private litCache: { step: number; nodes: Set<string>; arrows: Set<string> } | null = null;

  constructor(order: FlowOrder, opts: { reduced: boolean; now: number }) {
    this._order = order;
    this.reduced = opts.reduced;
    this.last = opts.now;
  }

  get order(): FlowOrder {
    return this._order;
  }

  /**
   * Swap in a recomputed order (the arrows changed mid-play). Keeps the step number, clamped
   * to the new length; a clamped step shows complete.
   */
  setOrder(order: FlowOrder): void {
    this._order = order;
    this.litCache = null;
    if (this.idx > this.total - 1) {
      this.idx = Math.max(0, this.total - 1);
      if (this.phase === "step") this.t = this.dur();
    }
  }

  get step(): number {
    return this.idx;
  }
  get total(): number {
    return this.order.steps.length;
  }

  private dur(i = this.idx): number {
    if (this.reduced) return FLOW.REDUCED_STEP_MS;
    return i === 0 ? FLOW.PULSE_MS : FLOW.TRAVEL_MS + FLOW.DWELL_MS;
  }

  /** On the last step with its animation complete, or past it: Play restarts from step 1 (UI says "Replay"). */
  atEnd(): boolean {
    return this.phase !== "step" || (this.idx >= this.total - 1 && this.t >= this.dur());
  }

  play(now: number): void {
    if (this.atEnd()) this.restart();
    this.playing = true;
    this.last = now;
  }

  pause(): void {
    this.playing = false;
  }

  toggle(now: number): void {
    if (this.playing) this.pause();
    else this.play(now);
  }

  /** Pauses, clamps and shows the step complete. */
  stepBy(dir: 1 | -1): void {
    this.playing = false;
    this.phase = "step";
    this.idx = Math.max(0, Math.min(this.total - 1, this.idx + dir));
    this.t = this.dur();
  }

  setSpeed(s: FlowSpeed): void {
    this.speed = s;
  }

  private restart(): void {
    this.idx = 0;
    this.t = 0;
    this.phase = "step";
  }

  /**
   * Wall-clock ms until the next visible change while nothing animates (reduced motion:
   * a step or the end hold just waits). 0 = animating now, or not playing.
   */
  idleMs(): number {
    if (!this.playing || !this.reduced) return 0;
    const left = this.phase === "step" ? this.dur() - this.t : this.phase === "hold" ? FLOW.END_HOLD_MS - this.t : 0;
    return Math.max(0, left / this.speed);
  }

  /**
   * Advance the clock. dt = min(now - last, maxDt) * speed, only while playing.
   * maxDt (default MAX_DT_MS) guards against jumps after a stalled frame; a caller that slept
   * for idleMs() passes that instead.
   */
  tick(now: number, maxDt: number = FLOW.MAX_DT_MS): FlowTick {
    const raw = now - this.last;
    this.last = now;
    if (!this.playing || this.phase === "done") return { stepChanged: false, changed: false, finished: false };
    const dt = Math.max(0, Math.min(raw, Math.max(maxDt, FLOW.MAX_DT_MS))) * this.speed;
    let stepChanged = false;
    let changed = false;
    if (this.phase === "step") {
      const before = this.t;
      this.t += dt;
      const d = this.dur();
      if (this.t >= d) {
        if (this.idx < this.total - 1) {
          this.t -= d;
          this.idx++;
          stepChanged = true;
        } else {
          this.phase = "hold";
          this.t -= d;
        }
      }
      changed = stepChanged || (!this.reduced && before < d);
    } else if (this.phase === "hold") {
      this.t += dt;
      if (this.t >= FLOW.END_HOLD_MS) {
        if (this.loop) {
          this.restart();
          stepChanged = true;
        } else {
          this.phase = "fade";
          this.t = 0;
          changed = true;
        }
      }
    }
    if (this.phase === "fade") {
      if (!changed) this.t += dt;
      const fade = this.reduced ? 0 : FLOW.FADE_MS;
      if (this.t >= fade) {
        this.phase = "done";
        this.playing = false;
        return { stepChanged, changed: true, finished: true };
      }
      changed = true;
    }
    return { stepChanged, changed, finished: false };
  }

  frame(): FlowFrame {
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    let travel = 1, pulse = 1;
    if (this.phase === "step" && !this.reduced) {
      if (this.idx === 0) pulse = clamp(this.t / FLOW.PULSE_MS);
      else {
        travel = clamp(this.t / FLOW.TRAVEL_MS);
        pulse = clamp((this.t - FLOW.TRAVEL_MS) / FLOW.DWELL_MS);
      }
    }
    let alpha = 1;
    if (this.phase === "fade") alpha = this.reduced ? 0 : clamp(1 - this.t / FLOW.FADE_MS);
    else if (this.phase === "done") alpha = 0;
    return { step: this.idx, travel, pulse, alpha };
  }

  /** Everything lit up to and including the current step (cached per step). */
  lit(): { nodes: ReadonlySet<string>; arrows: ReadonlySet<string> } {
    if (this.litCache?.step !== this.idx) {
      const nodes = new Set<string>(), arrows = new Set<string>();
      for (let i = 0; i <= this.idx && i < this.total; i++) {
        const s = this.order.steps[i]!;
        for (const n of s.nodes) nodes.add(n);
        for (const h of s.arrows) arrows.add(h.arrow);
        for (const h of s.backArrows) arrows.add(h.arrow);
        for (const h of s.deadEnds) arrows.add(h.arrow);
      }
      this.litCache = { step: this.idx, nodes, arrows };
    }
    return this.litCache;
  }

  current(): FlowStep {
    return this.order.steps[this.idx] ?? { nodes: [], arrows: [], backArrows: [], deadEnds: [] };
  }
}
