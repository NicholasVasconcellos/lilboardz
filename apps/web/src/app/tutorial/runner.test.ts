import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import type { Interaction } from "../engine/editor";
import { getLesson } from "./lessons";
import { seedLesson, TutorialRunner } from "./runner";
import { flush, useEditors } from "./testkit";

const mk = useEditors();

async function start(id: string, opts: { enterDelayMs?: number; successMs?: number } = {}) {
  const lesson = getLesson(id)!;
  const store = new BoardStore("tutorial", { persist: false });
  const seed = seedLesson(store, lesson);
  const ed = mk(store);
  ed.setTool("select");
  await store.whenLoaded;
  await flush();
  const onFinish = vi.fn();
  const runner = new TutorialRunner(ed, lesson, seed, { successMs: opts.successMs ?? 0, enterDelayMs: opts.enterDelayMs ?? 0, onFinish });
  return { ed, runner, onFinish, store, ref: (r: string) => runner.ctx().ref(r)! };
}

describe("TutorialRunner", () => {
  it("does not advance on a remote change", async () => {
    const { ed, runner } = await start("place-shapes");
    runner.skip(); // to sticky-place: created("sticky")
    await flush();
    expect(runner.getState().step.id).toBe("sticky-place");
    const other = new BoardStore("peer", { persist: false });
    const s: ShapeOf<"sticky"> = {
      id: "shape:remote01", type: "sticky", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "" },
    };
    other.put([s]);
    Y.applyUpdate(ed.store.doc, Y.encodeStateAsUpdate(other.doc));
    await flush();
    expect(ed.store.getShape("shape:remote01")).toBeDefined();
    expect(runner.getState().step.id).toBe("sticky-place");
    other.destroy();
  });

  it("holds completion until the interaction ends", async () => {
    const { ed, runner, ref } = await start("select-move-resize");
    runner.skip();
    await flush();
    expect(runner.getState().step.id).toBe("move");
    ed.interaction = { move() {}, up() {}, cancel() {} } satisfies Interaction;
    ed.store.update(ref("a"), { x: 300 });
    await flush();
    expect(runner.getState().step.id).toBe("move");
    ed.interaction = null;
    ed.requestRender();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await flush();
    expect(runner.getState().step.id).toBe("resize");
  });

  it("skip advances and prepares the board for the next step", async () => {
    const { ed, runner } = await start("connect-arrows");
    runner.skip(); // arrow-tool
    runner.skip(); // draw: next step needs the arrow, so it is drawn silently
    await flush();
    expect(runner.getState().step.id).toBe("stick");
    expect(ed.store.bindings().length).toBe(2);
  });

  it("a skipped step's silent result becomes $last, so the next step can use it", async () => {
    const { ed, runner } = await start("place-shapes");
    runner.skip(); // sticky-tool
    runner.skip(); // sticky-place: "type" needs $last, so the sticky is placed silently
    await flush();
    expect(runner.getState().step.id).toBe("type");
    const last = runner.ctx().ref("$last");
    expect(last && ed.store.getShape(last)?.type).toBe("sticky");
    runner.doItForMe();
    await flush();
    expect(runner.getState().step.id).toBe("geo-tool");
    expect(runner.forced).toBe(0);
  });

  it("skip moves on exactly one step when the silent run fires a camera change", async () => {
    const { ed, runner } = await start("move-around");
    // Make "zoom" need the pan, so skipping "pan" runs its simulate silently.
    runner.lesson.def.steps.zoom!.pre = () => false;
    try {
      runner.skip();
      await flush();
      expect(ed.camera).toBeDefined();
      expect(runner.getState().step.id).toBe("zoom");
    } finally {
      delete runner.lesson.def.steps.zoom!.pre;
    }
  });

  it("UI events a silent skip coalesced do not reach the next step a tick late", async () => {
    const { runner } = await start("place-shapes");
    const next = runner.lesson.def.steps["sticky-place"]!;
    const { done, pre } = next;
    // sticky-tool's simulate changes the tool (a coalesced UI event); the next step completes on any UI event.
    next.pre = () => false;
    next.done = (ev) => ev.kind === "ui";
    try {
      runner.skip();
      await flush();
      expect(runner.getState().step.id).toBe("sticky-place");
      expect(runner.getState().phase).toBe("active");
    } finally {
      next.done = done;
      if (pre) next.pre = pre;
      else delete next.pre;
    }
  });

  it("back returns to the previous step without undoing", async () => {
    const { ed, runner } = await start("place-shapes");
    runner.doItForMe();
    await flush();
    expect(runner.getState().step.id).toBe("sticky-place");
    runner.doItForMe();
    await flush();
    const n = ed.store.shapes().length;
    expect(runner.getState().step.id).toBe("type");
    runner.back();
    expect(runner.getState().step.id).toBe("sticky-place");
    expect(ed.store.shapes().length).toBe(n);
  });

  it("re-seeds when the target shape is deleted and bumps reseeded", async () => {
    const { ed, runner, ref } = await start("select-move-resize");
    const a = ref("a");
    ed.store.delete([a]);
    expect(ed.store.getShape(a)).toBeUndefined();
    runner.skip(); // entering "move" puts "a" back
    await flush();
    expect(ed.store.getShape(a)).toBeDefined();
    expect(runner.getState().reseeded).toBe(1);
  });

  it("state predicates already true on enter complete after the delay", async () => {
    vi.useFakeTimers();
    try {
      const lesson = getLesson("select-move-resize")!;
      const store = new BoardStore("tutorial", { persist: false });
      const seed = seedLesson(store, lesson);
      const ed = mk(store);
      ed.setTool("select");
      ed.setSelection([seed.refs.get("a")!]);
      const runner = new TutorialRunner(ed, lesson, seed, { successMs: 0, enterDelayMs: 400 });
      expect(runner.getState().step.id).toBe("select");
      vi.advanceTimersByTime(300);
      expect(runner.getState().step.id).toBe("select");
      vi.advanceTimersByTime(200);
      expect(runner.getState().step.id).toBe("move");
      runner.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("flow-play: real play then Esc-style stop completes; the play-through never writes to the doc", async () => {
    const { ed, runner, store } = await start("flow-play");
    ed.restoreSelection({ ids: [runner.ctx().ref("a")!], picked: [runner.ctx().ref("a")!] });
    await flush();
    expect(runner.getState().step.id).toBe("play");
    const before = Y.encodeStateVector(store.doc).toString();
    expect(ed.playFlow()).toBe(true);
    await flush();
    expect(runner.getState().step.id).toBe("stop");
    ed.flowCommand("toggle");
    await flush();
    expect(runner.getState().step.id).toBe("stop");
    ed.stopFlow();
    await flush();
    expect(runner.getState().phase).toBe("finished");
    expect(Y.encodeStateVector(store.doc).toString()).toBe(before);
  });

  it("flow-play: skipping select selects the start, so Play is offered", async () => {
    const { ed, runner } = await start("flow-play");
    runner.skip();
    await flush();
    expect(runner.getState().step.id).toBe("play");
    expect([...ed.selection]).toEqual([runner.ctx().ref("a")]);
    expect(ed.getUi().canPlayFlow).toBe(true);
  });

  it("flow-play: stopped during the play step's success pause, the stop step completes on entry", async () => {
    const { ed, runner } = await start("flow-play", { successMs: 20 });
    ed.restoreSelection({ ids: [runner.ctx().ref("a")!], picked: [runner.ctx().ref("a")!] });
    await flush();
    await new Promise((r) => setTimeout(r, 30));
    expect(runner.getState().step.id).toBe("play");
    expect(ed.playFlow()).toBe(true);
    await flush();
    expect(runner.getState().phase).toBe("success");
    ed.stopFlow(); // Esc before the stop step shows
    await new Promise((r) => setTimeout(r, 30));
    await flush();
    expect(runner.getState().step.id).toBe("stop");
    await new Promise((r) => setTimeout(r, 30));
    expect(runner.getState().phase).toBe("finished");
  });

  it("flow-play: skipping play while nothing plays starts it silently for the stop step", async () => {
    const { ed, runner } = await start("flow-play");
    runner.skip(); // select
    await flush();
    ed.playFlow([runner.ctx().ref("a")!]);
    ed.stopFlow(); // ended before the runner saw it
    await flush();
    runner.skip(); // play: stop step's pre needs playback, so it plays silently
    await flush();
    expect(runner.getState().step.id).toBe("stop");
    expect(ed.playback).not.toBeNull();
    ed.stopFlow();
    await flush();
    expect(runner.getState().phase).toBe("finished");
  });

  it("arrow-add-shape: skipping select selects the arrow, so its + is offered", async () => {
    const { ed, runner } = await start("arrow-add-shape");
    runner.skip();
    await flush();
    expect(runner.getState().step.id).toBe("add");
    expect([...ed.selection]).toEqual([runner.ctx().ref("r")]);
  });

  it("finishing calls onFinish with the lesson id", async () => {
    const { runner, onFinish } = await start("move-around");
    for (let i = 0; i < 3; i++) {
      runner.doItForMe();
      await flush();
    }
    expect(runner.getState().phase).toBe("finished");
    expect(onFinish).toHaveBeenCalledWith("move-around");
  });

  it("destroy removes every subscription", async () => {
    const { ed, runner } = await start("place-shapes");
    const l = vi.fn();
    runner.subscribe(l);
    runner.destroy();
    ed.setTool("sticky");
    ed.store.put([]);
    ed.createSticky({ x: 0, y: 0 });
    await flush();
    expect(l).not.toHaveBeenCalled();
    expect(runner.getState().step.id).toBe("sticky-tool");
  });
});
