/**
 * Runs one lesson on an editor (plan 11 §6.8). No React: the Coach reads `getState()`.
 *
 * A step completes only from the moment it is active (baseline taken on enter), only on
 * this client's own edits (see predicates.ts), and never in the middle of a drag.
 */
import type { AnyRecord, LessonStepText } from "@open-board/schema";
import type { Editor } from "../engine/editor";
import type { BoardStore } from "../store";
import { buildSeed, type Lesson, type StepDef, type StepRunCtx, type TourUi } from "./kit";
import { groupIdOf } from "../engine/commands";
import { isStatePredicate, type StepBase, type TourEvent } from "./predicates";
import { onTourSignal } from "./signals";

export interface RunnerState {
  lessonId: string;
  index: number;
  total: number;
  step: LessonStepText;
  def: StepDef;
  phase: "active" | "success" | "finished";
  /** Bumped each time missing shapes were put back (the Coach announces it). */
  reseeded: number;
}

export interface RunnerOptions {
  /** "Nice" pause before the next step (0 under reduced motion and in tests). */
  successMs?: number;
  /** Pause before completing a step whose state check was already true on enter. */
  enterDelayMs?: number;
  ui?: TourUi;
  onFinish?(lessonId: string): void;
}

export interface LessonSeed {
  records: AnyRecord[];
  refs: Map<string, string>;
}

/** Put a lesson's seed on an empty store as the starting state (not undoable). */
export function seedLesson(store: BoardStore, lesson: Lesson): LessonSeed {
  const seed = buildSeed(lesson.def);
  if (seed.records.length) store.put(seed.records);
  store.undoManager.clear();
  return seed;
}

export class TutorialRunner {
  private index = 0;
  private phase: RunnerState["phase"] = "active";
  private reseeded = 0;
  private state!: RunnerState;
  private listeners = new Set<() => void>();
  private offs: Array<() => void> = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private refs: Map<string, string>;
  private base!: StepBase;
  private memo: Record<string, unknown> = {};
  /** Events are ignored while true (re-seeding, silent skip). */
  private quiet = false;
  /** Silent skips whose coalesced UI events (a microtask later) are still to come: ignored too. */
  private settling = 0;
  /** Seed records going back in: they never become `$last`. */
  private seeding = false;
  private pending = false;
  private destroyed = false;
  /** Times "Do it for me" had to force a step (a lesson bug; tests assert 0). */
  forced = 0;

  constructor(readonly editor: Editor, readonly lesson: Lesson, private readonly seed: LessonSeed, private readonly opts: RunnerOptions = {}) {
    this.refs = new Map(seed.refs);
    const { store } = editor;
    this.offs.push(
      store.subscribe((change) => {
        // A silent skip still tracks `$last`: the next step may work on what it added.
        if (change.local && !this.seeding) {
          for (const id of change.added) {
            const s = store.getShape(id);
            if (s && s.type !== "arrow") this.refs.set("$last", id);
          }
        }
        this.dispatch({ kind: "store", change });
      }),
      editor.subscribeUi(() => {
        if (this.pending && !editor.isInteracting) return this.finishStep();
        this.dispatch({ kind: "ui" });
      }),
      editor.subscribeCamera((camera) => this.dispatch({ kind: "camera", camera })),
      editor.subscribeFrame(() => {
        if (this.pending && !editor.isInteracting) this.finishStep();
      }),
      onTourSignal((name) => this.dispatch({ kind: "signal", name })),
    );
    this.enter();
  }

  getState = (): RunnerState => this.state;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  ctx(): StepRunCtx {
    return {
      editor: this.editor,
      ref: (name) => this.refs.get(name),
      refs: this.refs,
      base: this.base,
      memo: this.memo,
      ui: this.opts.ui,
    };
  }

  private get steps() {
    return this.lesson.text.steps;
  }
  private def(i = this.index): StepDef {
    return this.lesson.def.steps[this.steps[i]!.id]!;
  }

  private emit() {
    const i = Math.min(this.index, this.steps.length - 1);
    this.state = {
      lessonId: this.lesson.text.id, index: i, total: this.steps.length, step: this.steps[i]!, def: this.def(i),
      phase: this.phase, reseeded: this.reseeded,
    };
    for (const l of [...this.listeners]) l();
  }

  private later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(t);
  }
  private clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  /** Put back seed records the step needs that are gone (one transaction, undo stack kept). */
  private reseed(def: StepDef): boolean {
    const { store } = this.editor;
    const missing = (def.needs ?? []).filter((r) => {
      const id = this.refs.get(r);
      return !id || !store.has(id);
    });
    if (!missing.length) return false;
    const back = this.seed.records.filter((r) => !store.has(r.id));
    // Bindings only when both ends are (or will be) there.
    const ids = new Set([...back.map((r) => r.id), ...store.shapes().map((s) => s.id)]);
    const put = back.filter((r) => !("fromId" in r) || (ids.has(r.fromId) && ids.has(r.toId)));
    this.quiet = this.seeding = true;
    try {
      store.transact(() => {
        store.put(put);
      });
    } finally {
      this.quiet = this.seeding = false;
    }
    for (const [ref, id] of this.seed.refs) this.refs.set(ref, id);
    return true;
  }

  private snapshot(): StepBase {
    const { editor } = this;
    const shapes = editor.store.shapes();
    return {
      camera: { ...editor.camera },
      ids: new Set(shapes.map((s) => s.id)),
      selection: [...editor.selection],
      themeId: editor.getUi().themeId,
      groups: new Set(shapes.map((s) => groupIdOf(s)).filter((g): g is string => !!g)),
      redoLen: editor.store.undoManager.redoStack.length,
    };
  }

  private enter() {
    this.clearTimers();
    this.pending = false;
    this.phase = "active";
    const def = this.def();
    if (this.reseed(def)) this.reseeded += 1;
    this.base = this.snapshot();
    this.memo = {};
    this.emit();
    if (def.done === "ack") return;
    if (def.done({ kind: "enter" }, this.ctx()) && isStatePredicate(def.done)) {
      const at = this.index;
      this.later(() => {
        if (this.index === at && this.phase === "active") this.complete();
      }, this.opts.enterDelayMs ?? 400);
    }
  }

  private dispatch(ev: TourEvent) {
    // Quiet covers every event kind: a silent skip's camera or UI change must not complete
    // (and, with no success pause, advance) the step being skipped.
    if (this.destroyed || this.quiet || this.settling || this.phase !== "active" || this.pending) return;
    const def = this.def();
    if (def.done === "ack") return;
    if (def.done(ev, this.ctx())) this.complete();
  }

  private complete() {
    if (this.phase !== "active") return;
    if (this.editor.isInteracting) {
      this.pending = true;
      return;
    }
    this.finishStep();
  }

  /** Shows the success state, then moves on. */
  private finishStep() {
    this.pending = false;
    if (this.phase !== "active") return;
    this.phase = "success";
    this.emit();
    const ms = this.opts.successMs ?? 700;
    const at = this.index;
    const go = () => {
      if (this.index === at && this.phase === "success") this.advance();
    };
    if (ms <= 0) go();
    else this.later(go, ms);
  }

  private advance() {
    if (this.index + 1 >= this.steps.length) {
      this.phase = "finished";
      this.clearTimers();
      this.emit();
      this.opts.onFinish?.(this.lesson.text.id);
      return;
    }
    this.index += 1;
    this.enter();
  }

  /** Next step without doing this one. Runs it silently first when the next step needs its result. */
  skip() {
    if (this.destroyed || this.phase === "finished") return;
    const next = this.index + 1 < this.steps.length ? this.def(this.index + 1) : null;
    if (next?.pre && !next.pre(this.ctx())) {
      this.quiet = true;
      try {
        this.def().simulate(this.ctx());
      } finally {
        this.quiet = false;
      }
      // The editor sends UI changes in a microtask queued during simulate: drop those too.
      this.settling += 1;
      queueMicrotask(() => {
        this.settling -= 1;
      });
    }
    this.advance();
  }

  /** Previous step again (board changes are kept). */
  back() {
    if (this.destroyed || this.index === 0) return;
    this.index -= 1;
    this.enter();
  }

  /** Runs the step's script. Completes anyway if the check didn't fire (DEV warns: a lesson bug). */
  doItForMe() {
    if (this.destroyed || this.phase !== "active") return;
    const def = this.def();
    if (def.done === "ack") return this.ack();
    const at = this.index;
    def.simulate(this.ctx());
    // UI state settles in a microtask; give it one macrotask before forcing.
    this.later(() => {
      if (this.index !== at || this.phase !== "active") return;
      if (this.pending) return;
      this.forced += 1;
      if (import.meta.env?.DEV) console.warn(`tutorial: ${this.lesson.text.id}/${this.steps[at]!.id} simulate did not complete the step`);
      this.complete();
    }, 0);
  }

  /** The card's "Got it" / "Finish" button. */
  ack() {
    if (this.destroyed || this.phase !== "active" || this.def().done !== "ack") return;
    this.finishStep();
  }

  destroy() {
    this.destroyed = true;
    this.clearTimers();
    for (const off of this.offs.splice(0)) off();
    this.listeners.clear();
  }
}
