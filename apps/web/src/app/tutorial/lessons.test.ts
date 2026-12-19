import { describe, expect, it } from "vitest";
import { LESSONS, parseRecord } from "@open-board/schema";
import { BoardStore } from "../store";
import { TOOLBAR_ITEMS, visibleItems } from "../prefs/toolbarLayout";
import { TOUR_ANCHORS } from "./anchors";
import { FEATURES, type FeatureEnv } from "./features";
import { buildSeed, type Anchor } from "./kit";
import { getLesson, LESSON_DEFS } from "./lessons";
import { seedLesson, TutorialRunner } from "./runner";
import { SANDBOX_LAYOUT } from "./sandbox";
import { flush, useEditors } from "./testkit";

const mk = useEditors();

async function start(id: string) {
  const lesson = getLesson(id)!;
  const store = new BoardStore("tutorial", { persist: false });
  const seed = seedLesson(store, lesson);
  const ed = mk(store);
  ed.setTool("select");
  // After the editor's own load-time zoom to fit, like the sandbox.
  await store.whenLoaded;
  await flush();
  const finished: string[] = [];
  const runner = new TutorialRunner(ed, lesson, seed, { successMs: 0, enterDelayMs: 0, onFinish: (l) => finished.push(l) });
  return { ed, runner, finished };
}

const anchorsOf = (a?: Anchor): Anchor[] => (a ? [a] : []);

describe("lesson data", () => {
  it("every lesson text has a def and every def step id exists in the text", () => {
    for (const t of LESSONS) {
      const def = LESSON_DEFS[t.id];
      expect(def, t.id).toBeDefined();
      expect(Object.keys(def!.steps).sort(), t.id).toEqual(t.steps.map((s) => s.id).sort());
    }
    expect(Object.keys(LESSON_DEFS).sort()).toEqual(LESSONS.map((l) => l.id).sort());
  });

  it("every tool anchor is in TOOLBAR_ITEMS and visible in SANDBOX_LAYOUT", () => {
    for (const def of Object.values(LESSON_DEFS)) for (const s of Object.values(def.steps)) {
      for (const a of [...anchorsOf(s.anchor), ...anchorsOf(s.fallbackAnchor)]) {
        if (a.kind !== "tool") continue;
        expect(TOOLBAR_ITEMS).toContain(a.id);
        expect(visibleItems(SANDBOX_LAYOUT)).toContain(a.id);
      }
    }
  });

  it("every ui anchor id is in TOUR_ANCHORS", () => {
    for (const def of Object.values(LESSON_DEFS)) for (const s of Object.values(def.steps)) {
      for (const a of [...anchorsOf(s.anchor), ...anchorsOf(s.fallbackAnchor)]) if (a.kind === "ui") expect(TOUR_ANCHORS).toContain(a.id);
    }
  });

  it("every seed record passes parseRecord", () => {
    for (const def of Object.values(LESSON_DEFS)) {
      for (const r of buildSeed(def).records) expect(() => parseRecord(r), `${def.id} ${r.id}`).not.toThrow();
    }
  });

  it("every step has keys or a demo (a11y), except ack steps", () => {
    for (const t of LESSONS) for (const s of t.steps) {
      const def = LESSON_DEFS[t.id]!.steps[s.id]!;
      if (def.done === "ack") continue;
      expect(!!(s.keys?.length || def.demo), `${t.id}/${s.id}`).toBe(true);
    }
  });

  it("ack is only used on a last step", () => {
    for (const t of LESSONS) t.steps.forEach((s, i) => {
      if (LESSON_DEFS[t.id]!.steps[s.id]!.done === "ack") expect(i, `${t.id}/${s.id}`).toBe(t.steps.length - 1);
    });
  });

  it("optional lessons: every R3 lesson's feature is on for a desktop with a keyboard; off without one where it needs keys", () => {
    const desk: FeatureEnv = { keyboard: true, hover: true, online: true, hasAction: () => true };
    for (const l of LESSONS) if (l.requires) expect(FEATURES[l.requires](desk), l.id).toBe(true);
    const touch: FeatureEnv = { keyboard: false, hover: false, online: true, hasAction: () => true };
    expect(FEATURES.fastBuild(touch)).toBe(false);
    expect(FEATURES.textCommands(touch)).toBe(false);
    expect(FEATURES.themeHover(touch)).toBe(false);
    expect(FEATURES.arrowAddShape(touch)).toBe(true);
    const unbound: FeatureEnv = { ...desk, hasAction: (id) => id !== "build.next.right" };
    expect(FEATURES.fastBuild(unbound)).toBe(false);
  });
});

describe("lessons complete headlessly", () => {
  it.each(LESSONS.map((l) => l.id))("%s: each step's simulate completes it", async (id) => {
    const { runner, finished, ed } = await start(id);
    const total = runner.getState().total;
    for (let i = 0; i < total; i++) {
      const st = runner.getState();
      expect(st.index, `${id} step ${i}`).toBe(i);
      expect(st.phase).toBe("active");
      if (st.def.done === "ack") runner.ack();
      else {
        st.def.simulate(runner.ctx());
        await flush();
      }
      // Moved on (or finished) without "Do it for me" forcing it.
      expect(runner.getState().index > i || runner.getState().phase === "finished", `${id}/${st.step.id} did not complete`).toBe(true);
    }
    expect(runner.getState().phase).toBe("finished");
    expect(runner.forced).toBe(0);
    expect(finished).toEqual([id]);
    expect(ed.store.shapes().length).toBeGreaterThanOrEqual(0);
    runner.destroy();
  });

  it.each(LESSONS.map((l) => l.id))("%s: Do it for me on every step finishes without forcing", async (id) => {
    const { runner } = await start(id);
    for (let i = 0; i < runner.getState().total; i++) {
      runner.doItForMe();
      await flush();
    }
    expect(runner.getState().phase).toBe("finished");
    expect(runner.forced).toBe(0);
    runner.destroy();
  });

  it.each(LESSONS.map((l) => l.id))("%s: Skip on every step reaches the end", async (id) => {
    const { runner } = await start(id);
    for (let i = 0; i < runner.getState().total; i++) {
      runner.skip();
      await flush();
    }
    expect(runner.getState().phase).toBe("finished");
    runner.destroy();
  });
});
