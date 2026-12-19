/** Flow play-through in the editor (jsdom). */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ShapeOf, ShapeRecord } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "./editor";
import * as render from "./render";
import * as cmd from "./commands";

vi.mock("./render", async (orig) => {
  const m = await orig<typeof import("./render")>();
  return { ...m, drawShape: vi.fn(m.drawShape) };
});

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
  vi.restoreAllMocks();
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  editors.push(ed);
  return ed;
}

const id = (n: string) => `shape:node${n}00`;
const aid = (n: string) => `shape:arrw${n}00`;
const geo = (n: string, x: number, y = 0, text = ""): ShapeOf<"geo"> => ({
  id: id(n), type: "geo", parentId: "page:main", index: `a${n}`, x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 60, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text },
});
const arrow = (n: string, heads: [string, string] = ["none", "arrow"]): ShapeOf<"arrow"> => ({
  id: aid(n), type: "arrow", parentId: "page:main", index: `b${n}`, x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: {
    start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, bend: 0, color: "black", dash: "solid", size: "m",
    arrowheadStart: heads[0] as "none", arrowheadEnd: heads[1] as "arrow", text: "",
  },
});
const bind = (a: string, terminal: "start" | "end", to: string) => ({
  id: `binding:${a}${terminal}000`, type: "arrow" as const, fromId: aid(a), toId: id(to), terminal,
  normalizedAnchor: { x: 0.5, y: 0.5 }, isPrecise: false,
});

/** A -> B -> C plus a lone D. Arrows 1 (A->B), 2 (B->C). */
function chain(ed: Editor) {
  ed.store.put([
    geo("1", 0, 0, "Start"), geo("2", 300, 0, "Review"), geo("3", 600, 0, "Ship"), geo("4", 0, 400),
    arrow("1"), arrow("2"),
    bind("1", "start", "1"), bind("1", "end", "2"), bind("2", "start", "2"), bind("2", "end", "3"),
  ] as never);
}

const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function key(ed: Editor, k: string, code = k, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key: k, code, bubbles: true, cancelable: true, ...init });
  ed.overlayCanvas.dispatchEvent(e);
  return e;
}


function fire(ed: Editor, type: string, x: number, y: number) {
  const E = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  const ev = new E(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  if ((ev as PointerEvent).pointerId === undefined) Object.defineProperty(ev, "pointerId", { value: 1 });
  if (!(ev as PointerEvent).pointerType) Object.defineProperty(ev, "pointerType", { value: "mouse" });
  ed.overlayCanvas.dispatchEvent(ev);
}

describe("flow play-through", () => {
  it("canPlayFlow is true for a shape with an outgoing arrow, false for a leaf and for an unconnected shape", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(true);
    ed.setSelection([id("3")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(false);
    ed.setSelection([id("4")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(false);
  });

  it("playFlow from one selected arrow starts at its tail shape", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([aid("2")]);
    expect(ed.playFlow()).toBe(true);
    expect(ed.playback!.order.start).toEqual([id("2")]);
  });

  it("a reversed arrow starts at its drawn end", () => {
    const ed = mk();
    chain(ed);
    ed.store.update(aid("2"), { props: { ...arrow("2", ["arrow", "none"]).props } });
    ed.setSelection([aid("2")]);
    expect(ed.flowStartIds()).toEqual([id("3")]);
  });

  it("a two-way arrow with one loose end does not start a flow; one-way with a loose head still does", async () => {
    const ed = mk();
    ed.store.put([geo("1", 0, 0), arrow("1", ["none", "none"]), bind("1", "start", "1")] as never);
    ed.setSelection([id("1")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(false);
    expect(ed.playFlow()).toBe(false);
    ed.setSelection([aid("1")]);
    expect(ed.flowStartIds()).toEqual([]);
    // Both ends attached: two-way plays.
    ed.store.put([geo("2", 300, 0), bind("1", "end", "2")] as never);
    ed.setSelection([aid("1")]);
    expect(ed.flowStartIds()).toEqual([id("1")]);
    ed.setSelection([id("2")]);
    expect(ed.playFlow()).toBe(true);
    ed.stopFlow();
    // One-way arrow, loose head: unchanged (plays to a dead end).
    ed.store.update(aid("1"), { props: { ...arrow("1").props } });
    ed.store.delete([bind("1", "end", "2").id]);
    ed.setSelection([id("1")]);
    expect(ed.playFlow()).toBe(true);
    expect(ed.playback!.order.steps[1]!.deadEnds.map((h) => h.arrow)).toEqual([aid("1")]);
  });

  it("a two-way arrow's losing duplicate start binding does not make its shape a flow start", async () => {
    const ed = mk();
    // Concurrent merge: two start bindings; the lowest id (A) wins, B is indexed but not an end.
    ed.store.put([
      geo("1", 0, 0), geo("2", 0, 200), geo("3", 300, 0), arrow("1", ["none", "none"]),
      { ...bind("1", "start", "1"), id: "binding:1start001" }, { ...bind("1", "start", "2"), id: "binding:1start002" },
      bind("1", "end", "3"),
    ] as never);
    ed.setSelection([id("2")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(false);
    expect(ed.flowStartIds()).toEqual([]);
    ed.setSelection([id("1")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(true);
  });

  it("ui.playback.atEnd is true only when paused on the fully shown last step", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    await tick();
    expect(ed.getUi().playback!.atEnd).toBe(false);
    ed.flowCommand("next");
    ed.flowCommand("next");
    await tick();
    expect(ed.getUi().playback!.atEnd).toBe(true);
    ed.flowCommand("toggle");
    await tick();
    expect(ed.getUi().playback).toMatchObject({ step: 1, playing: true, atEnd: false });
  });

  it("ui.playback.atEnd updates when reduced motion changes while paused", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.flowCommand("next");
    ed.flowCommand("next");
    await tick();
    expect(ed.getUi().playback!.atEnd).toBe(true);
    try {
      ed.prefs.set({ reducedMotion: true });
      await tick();
      expect(ed.getUi().playback!.atEnd).toBe(ed.playback!.atEnd());
    } finally {
      ed.prefs.set({ reducedMotion: false });
    }
  });

  it("playFlow from a frame starts at the sources inside it", () => {
    const ed = mk();
    chain(ed);
    const frame: ShapeOf<"frame"> = {
      id: "shape:frame00001", type: "frame", parentId: "page:main", index: "Zz", x: 250, y: -50, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 500, h: 200, name: "F" },
    };
    ed.store.put([frame]);
    ed.store.update(id("2"), { parentId: frame.id });
    ed.store.update(id("3"), { parentId: frame.id });
    ed.setSelection([frame.id]);
    // B has an incoming arrow from outside the frame, so it is not a source; nothing inside starts.
    expect(ed.flowStartIds()).toEqual([]);
    ed.store.update(id("1"), { parentId: frame.id });
    expect(ed.flowStartIds()).toEqual([id("1")]);
  });

  it("a frame's play starts at sources in nested frames too (swimlanes)", () => {
    const ed = mk();
    chain(ed);
    const fr = (n: string, parentId: string): ShapeOf<"frame"> => ({
      id: `shape:frame0000${n}`, type: "frame", parentId, index: `Z${n}`, x: -100, y: -100, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 900, h: 300, name: n },
    });
    const outer = fr("1", "page:main"), lane = fr("2", outer.id);
    ed.store.put([outer, lane]);
    for (const n of ["1", "2", "3"]) ed.store.update(id(n), { parentId: lane.id });
    ed.setSelection([outer.id]);
    expect(ed.flowStartIds()).toEqual([id("1")]);
  });

  it("canPlayFlow follows binding changes (cached by selection + graph version)", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("2")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(true);
    ed.store.delete([aid("2")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(false);
  });

  it("computing canPlayFlow for a shape does not scan every binding", async () => {
    const ed = mk();
    chain(ed);
    const spy = vi.spyOn(ed.store, "bindings");
    ed.setSelection([id("1")]);
    await tick();
    expect(ed.getUi().canPlayFlow).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("turning reduced motion on mid-play applies to the running player", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    expect(ed.playback!.reduced).toBe(false);
    try {
      ed.prefs.set({ reducedMotion: true });
      expect(ed.playback!.reduced).toBe(true);
    } finally {
      ed.prefs.set({ reducedMotion: false });
    }
  });

  it("playFlow with nothing selected starts at the board's sources", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([]);
    expect(ed.canPlayFlowFromStart()).toBe(true);
    expect(ed.playFlow()).toBe(true);
    expect(ed.playback!.order.start).toEqual([id("1")]);
    expect(ed.playback!.total).toBe(3);
  });

  it("playFlow writes nothing: store records unchanged and canUndo unchanged", () => {
    const ed = mk();
    chain(ed);
    const before = JSON.stringify([...ed.store.all()]);
    const undo = ed.store.canUndo();
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.flowCommand("next");
    ed.flowCommand("dim");
    ed.flowCommand("loop");
    ed.stopFlow();
    expect(JSON.stringify([...ed.store.all()])).toBe(before);
    expect(ed.store.canUndo()).toBe(undo);
  });

  it("nothing playable: toast and no player", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("3")]);
    expect(ed.playFlow()).toBe(false);
    expect(ed.playback).toBeNull();
    await tick();
    expect(ed.getUi().toast).toBe("Nothing flows out of this shape.");
  });

  it("ui.playback reports step/total and a label with the node text", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.flowCommand("next");
    await tick();
    expect(ed.getUi().playback).toMatchObject({ playing: false, step: 2, total: 3, speed: 1, dim: true, label: "Step 2 of 3: Review" });
    ed.flowCommand("speed");
    await tick();
    expect(ed.getUi().playback!.speed).toBe(2);
  });

  it("unreached shapes are dimmed in the scene env; frames and lit shapes are not; export env has no dim", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.flowCommand("next"); // A and B lit
    const draw = vi.mocked(render.drawShape);
    draw.mockClear();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const env = draw.mock.calls.find(([, s]) => (s as ShapeRecord).id === id("1"))?.[2];
    expect(env?.dim).toBeTypeOf("function");
    const shape = (n: string) => ed.store.getShape(id(n))!;
    expect(env!.dim!(shape("1"))).toBe(false);
    expect(env!.dim!(shape("2"))).toBe(false);
    expect(env!.dim!(shape("3"))).toBe(true);
    expect(env!.dim!({ ...shape("3"), type: "frame" } as ShapeRecord)).toBe(false);
    expect(ed.renderEnv().dim).toBeUndefined();
    // Dim off: no predicate at all.
    ed.flowCommand("dim");
    draw.mockClear();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    expect(draw.mock.calls[0]?.[2].dim).toBeUndefined();
  });

  it("Escape stops; Space toggles; ArrowRight steps and does not nudge the selection", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    expect(ed.playback!.playing).toBe(true);
    key(ed, " ", "Space");
    expect(ed.playback!.playing).toBe(false);
    const x = ed.store.getShape(id("1"))!.x;
    const e = key(ed, "ArrowRight");
    expect(e.defaultPrevented).toBe(true);
    expect(ed.playback!.step).toBe(1);
    key(ed, "ArrowDown");
    key(ed, "ArrowLeft");
    expect(ed.playback!.step).toBe(0);
    expect(ed.store.getShape(id("1"))!.x).toBe(x);
    expect(ed.store.getShape(id("1"))!.y).toBe(0);
    key(ed, "Escape");
    expect(ed.playback).toBeNull();
    // Selection stays; arrows nudge again once the flow is gone.
    expect(ed.selection.has(id("1"))).toBe(true);
    key(ed, "ArrowRight");
    expect(ed.store.getShape(id("1"))!.x).toBe(x + 1);
  });

  it("Shift+P starts from the selection", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("2")]);
    key(ed, "P", "KeyP", { shiftKey: true });
    expect(ed.playback?.order.start).toEqual([id("2")]);
  });

  it("flow keys outrank the presenting scope", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    const next = vi.fn();
    const off = ed.keymap.register("present.next", next);
    const pop = ed.keymap.pushScope("present"); // pushed after the flow scope
    key(ed, "ArrowRight");
    expect(next).not.toHaveBeenCalled();
    expect(ed.playback!.step).toBe(1);
    pop();
    off();
  });

  it("Space and arrows on a focused button belong to the button; Escape still stops", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    const btn = document.createElement("button");
    document.body.appendChild(btn);
    for (const [k, code] of [[" ", "Space"], ["ArrowRight", "ArrowRight"]] as const) {
      const e = new KeyboardEvent("keydown", { key: k, code, bubbles: true, cancelable: true });
      btn.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
    }
    expect(ed.playback!.playing).toBe(true);
    expect(ed.playback!.step).toBe(0);
    btn.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    expect(ed.playback).toBeNull();
    btn.remove();
  });

  it("starting a text edit stops the flow; switching to the sticky tool stops; hand tool does not", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.setTool("hand");
    expect(ed.playback).not.toBeNull();
    ed.setTool("select");
    ed.textEditor.start(id("1"));
    expect(ed.playback).toBeNull();
    ed.textEditor.stop();
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.setTool("sticky");
    expect(ed.playback).toBeNull();
  });

  it("a tap on empty canvas stops; a drag on empty canvas (marquee) and a tap on a shape do not", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    // Tap on a shape (A is at 0..100 x 0..60; camera starts at the origin).
    const shapeAt = ed.pageToScreen({ x: 50, y: 30 });
    fire(ed, "pointerdown", shapeAt.x, shapeAt.y);
    fire(ed, "pointerup", shapeAt.x, shapeAt.y);
    expect(ed.playback).not.toBeNull();
    const empty = ed.pageToScreen({ x: 2000, y: 2000 });
    fire(ed, "pointerdown", empty.x, empty.y);
    fire(ed, "pointermove", empty.x + 60, empty.y + 60);
    fire(ed, "pointerup", empty.x + 60, empty.y + 60);
    expect(ed.playback).not.toBeNull();
    // Wait out the double-click window so the next press is a plain tap.
    const now = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(now + 1000);
    fire(ed, "pointerdown", empty.x, empty.y);
    fire(ed, "pointerup", empty.x, empty.y);
    expect(ed.playback).toBeNull();
  });

  it("a shape deleted mid-play does not throw on the next overlay render", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.flowCommand("next");
    ed.flowCommand("next");
    // Deleting a shape (not its arrows) leaves the order as it was.
    ed.store.delete([id("2")]);
    ed.requestRender();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    expect(ed.playback).not.toBeNull();
  });

  it("arrows bound or unbound mid-play (draw, undo, remote) recompute the order from the same start", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.flowCommand("next");
    ed.flowCommand("next");
    expect(ed.playback!.total).toBe(3);
    // A new arrow C -> D is picked up.
    ed.store.put([arrow("3"), bind("3", "start", "3"), bind("3", "end", "4")] as never);
    expect(ed.playback!.total).toBe(4);
    expect(ed.playback!.order.steps[3]!.nodes).toEqual([id("4")]);
    expect(ed.playback!.step).toBe(2);
    // Removing B -> C shortens it; the step clamps.
    ed.store.delete([aid("2"), "binding:2start000", "binding:2end000"]);
    expect(ed.playback!.total).toBe(2);
    expect(ed.playback!.step).toBe(1);
    expect(ed.playback!.lit().nodes.has(id("3"))).toBe(false);
    // Nothing flows any more: the play-through stops.
    ed.store.delete([aid("1"), "binding:1start000", "binding:1end000"]);
    expect(ed.playback).toBeNull();
    expect(ed.keymap.hasScope("flow")).toBe(false);
  });

  it("a tap on a selection handle outside the shape does not stop the flow", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.setTool("select");
    ed.setCamera({ x: 200, y: 200, z: 1 });
    // A point in a handle's hit circle but off the shape.
    let at: { x: number; y: number } | undefined;
    for (const h of ed.handles()) {
      for (const [dx, dy] of [[-7, -7], [7, -7], [-7, 7], [7, 7], [0, -9], [0, 9], [-9, 0], [9, 0]] as const) {
        const p = ed.pageToScreen(h.p);
        const q = { x: p.x + dx, y: p.y + dy };
        if (!at && ed.handleAt(q) && !ed.getShapeAt(ed.screenToPage(q))) at = q;
      }
    }
    expect(at).toBeDefined();
    const now = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(now + 1000);
    fire(ed, "pointerdown", at!.x, at!.y);
    fire(ed, "pointerup", at!.x, at!.y);
    expect(ed.playback).not.toBeNull();
  });

  it("hidden (private) shapes are not traversed", () => {
    const ed = mk();
    chain(ed);
    ed.store.update(id("2"), { meta: { secret: true } });
    ed.setHidden((s) => s.meta.secret === true);
    ed.setSelection([id("1")]);
    ed.playFlow();
    // A -> (hidden B): a dead end, nothing further.
    expect(ed.playback!.total).toBe(2);
    expect(ed.playback!.order.steps[1]!.nodes).toEqual([]);
    expect(ed.playback!.order.steps[1]!.deadEnds.map((h) => h.arrow)).toEqual([aid("1")]);
  });

  it("destroy() with a running flow does not schedule further frames", async () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("1")]);
    ed.playFlow();
    ed.destroy();
    expect(ed.keymap.hasScope("flow")).toBe(false);
    const raf = vi.spyOn(globalThis, "requestAnimationFrame");
    await new Promise((r) => setTimeout(r, 50));
    expect(raf).not.toHaveBeenCalled();
    expect(ed.playback).toBeNull();
  });
});

describe("select connected / downstream", () => {
  it("connected ignores direction; downstream follows it; arrows walked are selected; locked shapes skipped", () => {
    const ed = mk();
    chain(ed);
    ed.setSelection([id("2")]);
    cmd.selectConnected(ed, "both");
    expect([...ed.selection].sort()).toEqual([aid("1"), aid("2"), id("1"), id("2"), id("3")].sort());
    ed.setSelection([id("2")]);
    cmd.selectConnected(ed, "down");
    expect([...ed.selection].sort()).toEqual([aid("2"), id("2"), id("3")].sort());
    ed.store.update(id("3"), { isLocked: true });
    ed.setSelection([id("1")]);
    cmd.selectConnected(ed, "down");
    expect([...ed.selection].sort()).toEqual([aid("1"), aid("2"), id("1"), id("2")].sort());
  });

  it("is cycle-safe and seeds from a selected arrow", () => {
    const ed = mk();
    chain(ed);
    ed.store.put([arrow("3"), bind("3", "start", "3"), bind("3", "end", "1")] as never);
    ed.setSelection([aid("3")]);
    cmd.selectConnected(ed, "down");
    expect(ed.selection.size).toBe(6);
    expect(cmd.hasConnections(ed)).toBe(true);
    ed.setSelection([id("4")]);
    expect(cmd.hasConnections(ed)).toBe(false);
  });
  it("downstream from a selected arrow skips the tail's other branches", () => {
    const ed = mk();
    chain(ed);
    ed.store.put([arrow("4"), bind("4", "start", "1"), bind("4", "end", "4")] as never);
    ed.setSelection([aid("1")]);
    cmd.selectConnected(ed, "down");
    expect([...ed.selection].sort()).toEqual([aid("1"), aid("2"), id("2"), id("3")].sort());
  });
});

