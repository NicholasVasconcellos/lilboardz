import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { ROOT_MAP, type ShapeOf } from "@open-board/schema";
import { BoardStore, type StoreChange } from "../store";
import type { Editor } from "../engine/editor";
import * as cmd from "../engine/commands";
import { drawArrow } from "./kit";
import {
  boundBetween, created, createdLinkedFrom, grouped, moved, panned, propChanged, redone, resized, seq, textEdited,
  undone, ungrouped, zoomed, type Predicate, type StepCtx, type TourEvent,
} from "./predicates";
import { flush, useEditors } from "./testkit";
import { groupIdOf } from "../engine/commands";

const mk = useEditors();

const sticky = (id: string, x = 0): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: `a${x / 100 + 1}`, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "" },
});

/** Feeds every editor event to a predicate; `hits` counts true results. */
function watch(ed: Editor, p: Predicate, refs: Record<string, string> = {}) {
  const shapes = ed.store.shapes();
  const ctx: StepCtx = {
    editor: ed,
    refs: new Map(Object.entries(refs)),
    ref: (n) => ctx.refs.get(n),
    base: {
      camera: { ...ed.camera }, ids: new Set(shapes.map((s) => s.id)), selection: [...ed.selection], themeId: ed.getUi().themeId,
      groups: new Set(shapes.map((s) => groupIdOf(s)).filter((g): g is string => !!g)), redoLen: ed.store.undoManager.redoStack.length,
    },
    memo: {},
  };
  const out = { hits: 0, ctx };
  const run = (ev: TourEvent) => {
    if (p(ev, ctx)) out.hits++;
  };
  const offs = [
    ed.store.subscribe((change: StoreChange) => run({ kind: "store", change })),
    ed.subscribeUi(() => run({ kind: "ui" })),
    ed.subscribeCamera((camera) => run({ kind: "camera", camera })),
  ];
  run({ kind: "enter" });
  return Object.assign(out, { off: () => offs.forEach((o) => o()) });
}

async function ready() {
  const ed = mk();
  await ed.store.whenLoaded;
  await flush();
  return ed;
}

describe("tutorial predicates", () => {
  it("created(sticky) fires for a local put and not for a remote one", async () => {
    const ed = await ready();
    const w = watch(ed, created("sticky"));
    const other = new BoardStore("other", { persist: false });
    other.put([sticky("shape:remote1", 400)]);
    Y.applyUpdate(ed.store.doc, Y.encodeStateAsUpdate(other.doc));
    expect(ed.store.getShape("shape:remote1")).toBeDefined();
    expect(w.hits).toBe(0);
    ed.store.put([sticky("shape:local01")]);
    expect(w.hits).toBe(1);
    expect(w.ctx.ref("$last")).toBe("shape:local01");
    other.destroy();
    void ROOT_MAP;
  });

  it("created does not fire on undo/redo", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const w = watch(ed, created("sticky"));
    ed.undo();
    ed.redo();
    expect(w.hits).toBe(0);
  });

  it("moved fires on x/y change, not on resize; resized the other way round", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const m = watch(ed, moved("a"), { a: "shape:aaaaaa1" });
    const r = watch(ed, resized("a"), { a: "shape:aaaaaa1" });
    ed.store.update("shape:aaaaaa1", { props: { w: 260 } });
    expect([m.hits, r.hits]).toEqual([0, 1]);
    ed.store.update("shape:aaaaaa1", { x: 40 });
    expect([m.hits, r.hits]).toEqual([1, 1]);
  });

  it("boundBetween is true for an arrow bound start→a, end→b and for the reverse", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1"), sticky("shape:bbbbbb1", 500)]);
    const w = watch(ed, boundBetween("a", "b"), { a: "shape:aaaaaa1", b: "shape:bbbbbb1" });
    drawArrow(ed, "shape:aaaaaa1", "shape:bbbbbb1");
    expect(w.hits).toBeGreaterThan(0);
    const w2 = watch(ed, boundBetween("b", "a"), { a: "shape:aaaaaa1", b: "shape:bbbbbb1" });
    ed.store.update("shape:aaaaaa1", { x: 10 });
    expect(w2.hits).toBeGreaterThan(0);
  });

  it("createdLinkedFrom is true after editor.quickCreate", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const w = watch(ed, createdLinkedFrom("a"), { a: "shape:aaaaaa1" });
    ed.setTool("select");
    ed.setSelection(["shape:aaaaaa1"]);
    expect(ed.quickCreate("shape:aaaaaa1", "right")).toBeTruthy();
    expect(w.hits).toBeGreaterThan(0);
  });

  it("grouped(3) is true after cmd.group, ungrouped after cmd.ungroup", async () => {
    const ed = await ready();
    const ids = ["shape:aaaaaa1", "shape:bbbbbb1", "shape:cccccc1"];
    ed.store.put(ids.map((id, i) => sticky(id, i * 300)));
    const g = watch(ed, grouped(3));
    ed.setSelection(ids);
    cmd.group(ed);
    expect(g.hits).toBe(1);
    const u = watch(ed, ungrouped(["a", "b", "c"]), { a: ids[0]!, b: ids[1]!, c: ids[2]! });
    cmd.ungroup(ed);
    expect(u.hits).toBe(1);
  });

  it("grouped ignores a group that existed at step start", async () => {
    const ed = await ready();
    const ids = ["shape:aaaaaa1", "shape:bbbbbb1", "shape:cccccc1"];
    ed.store.put(ids.map((id, i) => sticky(id, i * 300)));
    ed.setSelection(ids);
    cmd.group(ed);
    const g = watch(ed, grouped(3));
    ed.store.update(ids[0]!, { x: 5 });
    expect(g.hits).toBe(0);
  });

  it("textEdited needs editing to start and end with non-empty text", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const w = watch(ed, textEdited());
    ed.textEditor.start("shape:aaaaaa1");
    await flush();
    ed.textEditor.stop();
    await flush();
    expect(w.hits).toBe(0);
    ed.textEditor.start("shape:aaaaaa1");
    await flush();
    ed.store.update("shape:aaaaaa1", { props: { text: "hi" } });
    ed.textEditor.stop();
    await flush();
    expect(w.hits).toBe(1);
  });

  it("undone / redone follow the undo manager, not local edits", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const w = watch(ed, seq(undone(), redone()));
    ed.store.update("shape:aaaaaa1", { x: 30 });
    await flush();
    expect(w.ctx.memo.seq ?? 0).toBe(0);
    ed.undo();
    await flush();
    expect(w.ctx.memo.seq).toBe(1);
    ed.redo();
    await flush();
    expect(w.hits).toBe(1);
  });

  it("panned / zoomed compare against the baseline camera", async () => {
    const ed = await ready();
    const pan = watch(ed, panned(80));
    const zoom = watch(ed, zoomed(1.15));
    const c = ed.camera;
    ed.setCamera({ x: c.x + 20 / c.z, y: c.y, z: c.z });
    expect(pan.hits).toBe(0);
    ed.setCamera({ x: c.x + 200 / c.z, y: c.y, z: c.z });
    expect(pan.hits).toBe(1);
    expect(zoom.hits).toBe(0);
    ed.zoomBy(1.5);
    expect(zoom.hits).toBe(1);
  });

  it("propChanged sees a props.color change and ignores x/y", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const w = watch(ed, propChanged("a", ["color"]), { a: "shape:aaaaaa1" });
    ed.store.update("shape:aaaaaa1", { x: 99 });
    expect(w.hits).toBe(0);
    ed.store.update("shape:aaaaaa1", { props: { color: "blue" } });
    expect(w.hits).toBe(1);
  });

  it("seq advances in order only", async () => {
    const ed = await ready();
    ed.store.put([sticky("shape:aaaaaa1")]);
    const w = watch(ed, seq(resized("a"), moved("a")), { a: "shape:aaaaaa1" });
    ed.store.update("shape:aaaaaa1", { x: 10 });
    expect(w.ctx.memo.seq ?? 0).toBe(0);
    ed.store.update("shape:aaaaaa1", { props: { w: 300 } });
    expect(w.ctx.memo.seq).toBe(1);
    ed.store.update("shape:aaaaaa1", { x: 20 });
    expect(w.hits).toBe(1);
  });
});
