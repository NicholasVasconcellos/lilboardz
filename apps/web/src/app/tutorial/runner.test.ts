import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import type { Interaction } from "../engine/editor";
import { getLesson } from "./lessons";
import { seedLesson, TutorialRunner } from "./runner";
import { flush, useEditors } from "./testkit";

const mk = useEditors();

async function start(id: string, opts: { enterDelayMs?: number } = {}) {
  const lesson = getLesson(id)!;
  const store = new BoardStore("tutorial", { persist: false });
  const seed = seedLesson(store, lesson);
  const ed = mk(store);
  ed.setTool("select");
  await store.whenLoaded;
  await flush();
  const onFinish = vi.fn();
  const runner = new TutorialRunner(ed, lesson, seed, { successMs: 0, enterDelayMs: opts.enterDelayMs ?? 0, onFinish });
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
