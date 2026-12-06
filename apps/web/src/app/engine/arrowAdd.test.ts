/** Plan 10: "+" on a loose arrow end adds a shape there, bound. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { arrowEndBox, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor, type PointerInfo } from "./editor";
import * as tools from "./tools";
import { ArrowHandleInteraction, PointingInteraction } from "./tools";

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

const editors: Editor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) {
    e.destroy();
    e.store.destroy();
  }
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  editors.push(ed);
  ed.setTool("select");
  return ed;
}

const ptr = (x: number, y: number, o: Partial<PointerInfo> = {}): PointerInfo => ({
  screen: { x, y }, page: { x, y }, shift: false, alt: false, mod: false, toggle: false, button: 0,
  pointerType: "mouse", pressure: 0.5, coalesced: [], ...o,
});

const base = { parentId: "page:main", rotation: 0, opacity: 1, isLocked: false, meta: {} };
const ARROW = "shape:arrow001";
const arrow = (start: { x: number; y: number }, end: { x: number; y: number }, extra: Partial<ShapeOf<"arrow">["props"]> = {}, rec: Partial<ShapeOf<"arrow">> = {}): ShapeOf<"arrow"> => ({
  ...base, id: ARROW, type: "arrow", index: "a5", x: 0, y: 0,
  props: { start, end, bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "", ...extra },
  ...rec,
});
const geo = (id: string, x: number, y: number, extra: Partial<ShapeOf<"geo">["props"]> = {}, rec: Partial<ShapeOf<"geo">> = {}): ShapeOf<"geo"> => ({
  ...base, id, type: "geo", index: "a1", x, y,
  props: { w: 100, h: 60, geo: "ellipse", color: "red", fill: "solid", dash: "solid", size: "m", align: "middle", text: "src", ...extra },
  ...rec,
});
const sticky = (id: string, x: number, y: number): ShapeOf<"sticky"> => ({
  ...base, id, type: "sticky", index: "a1", x, y,
  props: { w: 200, h: 200, color: "blue", size: "m", align: "middle", text: "note" },
});

/** Loose straight arrow (0,0) -> (200,0), selected. */
function setup(a: ShapeOf<"arrow"> = arrow({ x: 0, y: 0 }, { x: 200, y: 0 })) {
  const ed = mk();
  ed.store.put([a]);
  ed.setSelection([a.id]);
  return ed;
}
const defaultSize = (ed: Editor) => {
  const b = tools.defaultBox(ed, "geo", { x: 0, y: 0 });
  return { w: b.w, h: b.h };
};
const added = (ed: Editor) => ed.store.shapes().filter((s) => s.type !== "arrow" && s.id !== "shape:src00001" && s.type !== "frame");
const bindingOf = (ed: Editor, terminal: "start" | "end") => ed.bindingsOf(ARROW).find((b) => b.terminal === terminal);

describe("arrow end add", () => {
  it("shows a + on each loose end of a selected arrow", () => {
    const ed = setup();
    const dots = ed.arrowAddDots();
    expect(dots.map((d) => d.terminal).sort()).toEqual(["end", "start"]);
  });

  it("shows only the loose end's + when the other end is bound", () => {
    const ed = setup();
    ed.store.put([geo("shape:src00001", -100, -30)]);
    ed.store.put([ed.makeBinding(ARROW, "start", "shape:src00001", { x: 1, y: 0.5 })]);
    expect(ed.arrowAddDots().map((d) => d.terminal)).toEqual(["end"]);
  });

  it("no + when both ends are bound, the arrow is locked, the tool is not select, or text is being edited", () => {
    const ed = setup();
    ed.store.put([geo("shape:src00001", -100, -30), geo("shape:src00002", 200, -30)]);
    ed.store.put([
      ed.makeBinding(ARROW, "start", "shape:src00001", { x: 1, y: 0.5 }),
      ed.makeBinding(ARROW, "end", "shape:src00002", { x: 0, y: 0.5 }),
    ]);
    expect(ed.arrowAddDots()).toEqual([]);
    expect(ed.arrowFreeEnd(ARROW)).toBeNull();

    const locked = setup(arrow({ x: 0, y: 0 }, { x: 200, y: 0 }, {}, { isLocked: true }));
    expect(locked.arrowAddDots()).toEqual([]);
    expect(locked.arrowAddShape(ARROW)).toBeNull();

    const tool = setup();
    tool.setTool("geo");
    tool.setSelection([ARROW]);
    expect(tool.arrowAddDots()).toEqual([]);

    const editing = setup();
    editing.textEditor.start(ARROW, false);
    expect(editing.arrowAddDots()).toEqual([]);
  });

  it("no + when the arrow is shorter than 40 screen px", () => {
    const ed = setup(arrow({ x: 0, y: 0 }, { x: 30, y: 0 }));
    expect(ed.arrowAddDots()).toEqual([]);
    ed.setCamera({ x: 0, y: 0, z: 2 });
    expect(ed.arrowAddDots().length).toBe(2);
  });

  it("the + sits 22 screen px past the tip at any zoom", () => {
    for (const z of [0.5, 1, 3]) {
      const ed = setup(arrow({ x: 0, y: 0 }, { x: 200, y: 0 }));
      ed.setCamera({ x: 0, y: 0, z });
      const end = ed.arrowAddDots().find((d) => d.terminal === "end")!;
      expect(end.p.x).toBeCloseTo(200 + 22 / z);
      expect(end.p.y).toBeCloseTo(0);
      const start = ed.arrowAddDots().find((d) => d.terminal === "start")!;
      expect(start.p.x).toBeCloseTo(-22 / z);
    }
  });

  it("click creates the default geo with its left-side midpoint on the tip, bound at the left midpoint", () => {
    const ed = setup();
    const size = defaultSize(ed);
    const id = ed.arrowAddShape(ARROW, "end")!;
    const s = ed.store.getShape(id) as ShapeOf<"geo">;
    expect(s.type).toBe("geo");
    expect(s.props.geo).toBe(ed.styles.geo);
    expect(s.props.text).toBe("");
    expect({ x: s.x, y: s.y + s.props.h / 2 }).toEqual({ x: 200, y: 0 });
    expect({ w: s.props.w, h: s.props.h }).toEqual(size);
    const b = bindingOf(ed, "end")!;
    expect(b.toId).toBe(id);
    expect(b.normalizedAnchor).toEqual({ x: 0, y: 0.5 });
    expect(b.isPrecise).toBe(true);
    // The drawn end stays on the tip.
    const [, tip] = ed.geom(ed.store.getShape(ARROW)!).outline;
    expect(tip!.x).toBeCloseTo(200);
    expect(tip!.y).toBeCloseTo(0);
  });

  it("start terminal creates the shape before the arrow, bound at the side facing it", () => {
    const ed = setup();
    const id = ed.arrowAddShape(ARROW, "start")!;
    const s = ed.store.getShape(id) as ShapeOf<"geo">;
    expect(s.x + s.props.w).toBeCloseTo(0);
    expect(s.y + s.props.h / 2).toBeCloseTo(0);
    expect(bindingOf(ed, "start")!.normalizedAnchor).toEqual({ x: 1, y: 0.5 });
  });

  it("up, down and left arrows pick bottom, top and right sides", () => {
    const cases: Array<[{ x: number; y: number }, { x: number; y: number }]> = [
      [{ x: 0, y: -1 }, { x: 0.5, y: 1 }], // arrow up: shape's bottom faces it
      [{ x: 0, y: 1 }, { x: 0.5, y: 0 }], // down: top
      [{ x: -1, y: 0 }, { x: 1, y: 0.5 }], // left: right side
    ];
    for (const [d, anchor] of cases) {
      const ed = setup(arrow({ x: 0, y: 0 }, { x: d.x * 200, y: d.y * 200 }));
      ed.arrowAddShape(ARROW, "end");
      expect(bindingOf(ed, "end")!.normalizedAnchor).toEqual(anchor);
    }
  });

  it("elbow and curved arrows pick the side of their last segment / tangent", () => {
    // Elbow from (0,0) to (200,200), loose: the route's last segment is vertical or horizontal; the side follows it.
    const el = setup(arrow({ x: 0, y: 0 }, { x: 200, y: 200 }, { kind: "elbow" }));
    const g = el.geom(el.store.getShape(ARROW)!);
    const route = g.path!;
    const last = route[route.length - 2]!;
    const vertical = Math.abs(last.x - 200) < 1e-6;
    el.arrowAddShape(ARROW, "end");
    expect(bindingOf(el, "end")!.normalizedAnchor).toEqual(vertical ? { x: 0.5, y: 0 } : { x: 0, y: 0.5 });

    // Curved, mostly horizontal chord but a big bend: the tangent at the tip is mostly vertical.
    const cu = setup(arrow({ x: 0, y: 0 }, { x: 200, y: 0 }, { kind: "curved", bend: 200 }));
    cu.arrowAddShape(ARROW, "end");
    // Control point is below the chord (+y): the curve comes up into the tip, so the shape is above it.
    expect(bindingOf(cu, "end")!.normalizedAnchor).toEqual({ x: 0.5, y: 1 });
  });

  it("a hand-edited elbow route: the side follows the drawn last segment", () => {
    const got: unknown[] = [];
    for (const axis of ["x", "y"] as const) {
      const ed = setup(arrow({ x: 0, y: 0 }, { x: 200, y: 200 }, { kind: "elbow", route: { axis, lanes: [100] } }));
      const path = ed.geom(ed.store.getShape(ARROW)!).path!;
      const vertical = Math.abs(path[path.length - 2]!.x - 200) < 1e-6;
      ed.arrowAddShape(ARROW, "end");
      const anchor = bindingOf(ed, "end")!.normalizedAnchor;
      expect(anchor).toEqual(vertical ? { x: 0.5, y: 0 } : { x: 0, y: 0.5 });
      got.push(anchor);
    }
    // The two routes enter the tip from different sides (so one differs from the automatic route).
    expect(got[0]).not.toEqual(got[1]);
  });

  it("copies the other end's sticky/geo type and props with text cleared", () => {
    const ed = setup();
    ed.store.put([geo("shape:src00001", -100, -30)]);
    ed.store.put([ed.makeBinding(ARROW, "start", "shape:src00001", { x: 1, y: 0.5 })]);
    const s = ed.store.getShape(ed.arrowAddShape(ARROW)!) as ShapeOf<"geo">;
    expect(s.props).toMatchObject({ geo: "ellipse", color: "red", fill: "solid", w: 100, h: 60, text: "" });

    const st = setup();
    st.store.put([sticky("shape:src00001", -200, -100)]);
    st.store.put([st.makeBinding(ARROW, "start", "shape:src00001", { x: 1, y: 0.5 })]);
    const n = st.store.getShape(st.arrowAddShape(ARROW)!) as ShapeOf<"sticky">;
    expect(n.type).toBe("sticky");
    expect(n.props).toMatchObject({ color: "blue", text: "" });
  });

  it("copies a locked source shape (only the arrow must be unlocked)", () => {
    const ed = setup();
    ed.store.put([geo("shape:src00001", -100, -30, {}, { isLocked: true })]);
    ed.store.put([ed.makeBinding(ARROW, "start", "shape:src00001", { x: 1, y: 0.5 })]);
    const s = ed.store.getShape(ed.arrowAddShape(ARROW)!)!;
    expect(s.isLocked).toBe(false);
    expect((s.props as { geo: string }).geo).toBe("ellipse");
  });

  it("falls back to styles.geo when the other end is loose or bound to a non-geo shape", () => {
    const ed = setup();
    ed.store.put([{ ...base, id: "shape:src00001", type: "text", index: "a1", x: -100, y: -10, props: { w: 80, color: "black", size: "m", align: "start", autoSize: true, text: "t" } } as ShapeRecord]);
    ed.store.put([ed.makeBinding(ARROW, "start", "shape:src00001", { x: 1, y: 0.5 })]);
    (ed as unknown as { geoKind: string }).geoKind = "diamond";
    const s = ed.store.getShape(ed.arrowAddShape(ARROW)!) as ShapeOf<"geo">;
    expect(s.type).toBe("geo");
    expect(s.props.geo).toBe("diamond");
  });

  it("steps past an occupied spot and the arrow end follows the shape", () => {
    const ed = setup();
    const size = defaultSize(ed);
    ed.store.put([geo("shape:block001", 210, -20, { w: 40, h: 40 })]);
    const id = ed.arrowAddShape(ARROW, "end")!;
    const s = ed.store.getShape(id) as ShapeOf<"geo">;
    expect(s.x).toBe(200 + size.w + 80);
    // The stored end moved to the contact, and the drawn end is on the shape.
    const a = ed.store.getShape(ARROW) as ShapeOf<"arrow">;
    expect(a.props.end).toEqual({ x: s.x, y: 0 });
    const [, tip] = ed.geom(a).outline;
    expect(tip!.x).toBeCloseTo(s.x);
  });

  it("arrowAddPlan matches the shared arrowEndBox for the same inputs", () => {
    const ed = setup();
    const size = defaultSize(ed);
    ed.store.put([geo("shape:block001", 210, -20, { w: 40, h: 40 })]);
    const plan = ed.arrowAddPlan(ARROW, "end")!;
    const want = arrowEndBox({ x: 200, y: 0 }, "right", size, [ed.geom(ed.store.getShape("shape:block001")!).bounds]);
    expect({ x: plan.shape.x, y: plan.shape.y }).toEqual({ x: want.x, y: want.y });
    expect(plan.stepped).toBe(true);
  });

  it("parents the new shape into the frame under it", () => {
    const ed = setup();
    ed.store.put([{ ...base, id: "shape:frame001", type: "frame", index: "a0", x: 0, y: -400, props: { w: 800, h: 800, name: "F" } } as ShapeRecord]);
    ed.setSelection([ARROW]);
    const s = ed.store.getShape(ed.arrowAddShape(ARROW, "end")!)!;
    expect(s.parentId).toBe("shape:frame001");
  });

  it("one undo removes the shape and binding and restores the arrow props", () => {
    const ed = setup();
    ed.store.put([geo("shape:block001", 210, -20, { w: 40, h: 40 })]);
    const before = ed.store.undoManager.undoStack.length;
    const shapesBefore = ed.store.shapes().length;
    ed.arrowAddShape(ARROW, "end");
    ed.textEditor.stop();
    expect(ed.store.undoManager.undoStack.length).toBe(before + 1);
    ed.undo();
    expect(ed.store.shapes().length).toBe(shapesBefore);
    expect(ed.bindingsOf(ARROW)).toEqual([]);
    expect((ed.store.getShape(ARROW) as ShapeOf<"arrow">).props.end).toEqual({ x: 200, y: 0 });
  });

  it("selects the new shape and starts text editing", () => {
    const ed = setup();
    const id = ed.arrowAddShape(ARROW)!;
    expect([...ed.selection]).toEqual([id]);
    expect(ed.textEditor.editingId).toBe(id);
    expect(ed.quickId).toBe(id);
  });

  it("pointer: click on the + creates; drag on the + moves the end without creating", () => {
    const ed = setup();
    const it1 = tools.startInteraction(ed, ptr(222, 0))!;
    expect(it1).toBeInstanceOf(PointingInteraction);
    it1.up(ptr(222, 0));
    expect(added(ed).length).toBe(1);

    const ed2 = setup();
    const it2 = tools.startInteraction(ed2, ptr(222, 0)) as PointingInteraction;
    it2.move(ptr(260, 50));
    expect(it2.inner).toBeInstanceOf(ArrowHandleInteraction);
    it2.up(ptr(260, 50));
    expect(added(ed2).length).toBe(0);
    const a = ed2.store.getShape(ARROW) as ShapeOf<"arrow">;
    expect(a.x + a.props.end.x).not.toBe(200);
  });

  it("drag from the + keeps the grab offset (no jump); over a shape the pointer picks the binding", () => {
    const ed = setup();
    const it1 = tools.startInteraction(ed, ptr(222, 0)) as PointingInteraction;
    it1.move(ptr(260, 50));
    let a = ed.store.getShape(ARROW) as ShapeOf<"arrow">;
    expect({ x: a.x + a.props.end.x, y: a.y + a.props.end.y }).toEqual({ x: 238, y: 50 });
    // Pointer over a shape whose edge the offset tip would miss: binds to it.
    ed.store.put([geo("shape:tgt00001", 300, 80, { w: 100, h: 100 })]);
    it1.move(ptr(305, 120));
    it1.up(ptr(305, 120));
    expect(bindingOf(ed, "end")?.toId).toBe("shape:tgt00001");
    a = ed.store.getShape(ARROW) as ShapeOf<"arrow">;
    expect(a.x + a.props.end.x).toBe(305);
  });

  it("touch uses a bigger hit area", () => {
    const ed = setup();
    expect(ed.arrowAddAt({ x: 222 + 15, y: 0 })).toBeNull();
    expect(ed.arrowAddAt({ x: 222 + 15, y: 0 }, true)).toEqual({ id: ARROW, terminal: "end" });
  });

  it("a hovered arrow's + yields to a resize handle of another selected shape", () => {
    const ed = setup();
    ed.store.put([geo("shape:other001", 222, -30)]);
    ed.setSelection(["shape:other001"]);
    ed.arrowAddId = ARROW;
    const dots = ed.arrowAddDots();
    expect(dots.map((d) => d.terminal)).toEqual(["start"]);
    // The handle wins the press.
    expect(ed.arrowAddAt({ x: 222, y: 0 })).toBeNull();
  });

  it("hovering an unselected loose arrow sets arrowAddId; leaving the keep-alive area clears it", () => {
    const ed = setup();
    ed.setSelection([]);
    const hover = (ed as unknown as { updateArrowAddHover(i: PointerInfo, h: string | null): boolean }).updateArrowAddHover.bind(ed);
    expect(hover(ptr(100, 0), ARROW)).toBe(false);
    expect(ed.arrowAddId).toBe(ARROW);
    expect(ed.arrowAddDots().length).toBe(2);
    // Travelling out to the + keeps it.
    expect(hover(ptr(205, 0), null)).toBe(false);
    expect(ed.arrowAddId).toBe(ARROW);
    expect(hover(ptr(222, 0), null)).toBe(true);
    expect(ed.arrowAddHover).toEqual({ id: ARROW, terminal: "end" });
    // Far away: gone.
    hover(ptr(600, 400), null);
    expect(ed.arrowAddId).toBeNull();
    expect(ed.arrowAddHover).toBeNull();
  });

  it("Mod+Enter adds at the loose end; plain Enter still edits the label", () => {
    const ed = setup();
    ed.overlayCanvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    expect(ed.textEditor.editingId).toBe(ARROW);
    ed.textEditor.stop();
    ed.setSelection([ARROW]);
    const e = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    ed.overlayCanvas.dispatchEvent(e);
    expect(added(ed).length).toBe(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it("Mod+Enter falls through when no arrow with a loose end is selected", () => {
    const ed = mk();
    ed.store.put([geo("shape:src00001", 0, 0)]);
    ed.setSelection(["shape:src00001"]);
    const e = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    ed.overlayCanvas.dispatchEvent(e);
    expect(ed.store.shapes().length).toBe(1);
    expect(e.defaultPrevented).toBe(false);
  });

  it("arrowAddPlan writes nothing to the store", () => {
    const ed = setup();
    const n = ed.store.shapes().length;
    const plan = ed.arrowAddPlan(ARROW, "end");
    expect(plan).not.toBeNull();
    expect(ed.store.shapes().length).toBe(n);
    expect(ed.store.getShape(plan!.shape.id)).toBeUndefined();
  });

  it("arrowAddPlan (runs on hover render) allocates no id or index; arrowAddShape does", () => {
    const ed = setup();
    const spy = vi.spyOn(ed, "indexAbove");
    const plan = ed.arrowAddPlan(ARROW, "end")!;
    expect(spy).not.toHaveBeenCalled();
    expect(plan.shape.index).toBe("a0");
    const a = ed.arrowAddPlan(ARROW, "end")!;
    expect(a.shape.id).toBe(plan.shape.id);
    const id = ed.arrowAddShape(ARROW, "end")!;
    expect(id).not.toBe(plan.shape.id);
    expect(spy).toHaveBeenCalled();
    expect(ed.store.getShape(id)!.index > ed.store.getShape(ARROW)!.index).toBe(true);
  });

  it("loose arrow + adds the theme's default node", () => {
    const ed = setup();
    ed.applyTheme("amorphous");
    expect(ed.defaultNode("geo").type).toBe("sticky");
    const id = ed.arrowAddShape(ARROW, "end")!;
    expect(ed.store.getShape(id)!.type).toBe("sticky");
  });

  it("arrowAddTarget does not write state; deleting the hovered arrow clears it", () => {
    const ed = setup();
    ed.setSelection([]);
    ed.arrowAddId = ARROW;
    expect(ed.arrowAddTarget()?.arrow.id).toBe(ARROW);
    ed.store.delete([ARROW]);
    expect(ed.arrowAddId).toBeNull();
    expect(ed.arrowAddTarget()).toBeNull();
  });

  it("no + on an arrow hidden from this user", () => {
    const ed = setup();
    ed.hidden = (s) => s.id === ARROW;
    expect(ed.arrowAddDots()).toEqual([]);
    expect(ed.arrowFreeEnd(ARROW)).toBeNull();
  });
});
