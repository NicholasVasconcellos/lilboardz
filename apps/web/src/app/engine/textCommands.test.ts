import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MAX_RECORDS, SIDE_ANCHORS, type ShapeOf } from "@open-board/schema";
import { planCommand, type Plan } from "@open-board/schema/commands";
import { BoardStore } from "../store";
import { Editor } from "./editor";
import { applyPlan, planBox, runCommandLine, BOARD_FULL } from "./textCommands";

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
  return ed;
}

const plan = (line: string): Plan => {
  const r = planCommand(line);
  if (!r.ok) throw new Error(r.errors[0]!.message);
  return r.plan;
};

describe("text commands (web adapter)", () => {
  it("applyPlan writes shapes and bindings as one undo step", () => {
    const ed = mk();
    const r = applyPlan(ed, plan("#flow A, B, C"), { x: 0, y: 0 });
    expect(r.ok).toBe(true);
    expect(ed.store.shapes()).toHaveLength(5); // 3 nodes + 2 arrows
    expect(ed.store.bindings()).toHaveLength(4);
    ed.undo();
    expect(ed.store.size).toBe(0);
    ed.redo();
    expect(ed.store.shapes()).toHaveLength(5);
    expect(ed.store.bindings()).toHaveLength(4);
  });

  it("selects the plan's select refs and switches to the select tool", () => {
    const ed = mk();
    const r = applyPlan(ed, plan("#swimlane A, B"), { x: 0, y: 0 });
    if (!r.ok) throw new Error();
    expect(ed.tool).toBe("select");
    expect([...ed.selection]).toEqual(r.top);
    expect(r.top).toHaveLength(1);
    expect(ed.store.getShape(r.top[0]!)?.type).toBe("frame");
  });

  it("plan is centred on the anchor", () => {
    const ed = mk();
    const p = plan("#grid 2, 2");
    applyPlan(ed, p, { x: 1000, y: -500 });
    const xs = ed.store.shapes().map((s) => s.x), ys = ed.store.shapes().map((s) => s.y);
    expect(Math.min(...xs)).toBe(1000 - p.bounds.w / 2);
    expect(Math.min(...ys)).toBe(-500 - p.bounds.h / 2);
    expect(planBox(p.bounds, { x: 0, y: 0 })).toEqual({ x: -p.bounds.w / 2, y: -p.bounds.h / 2, ...p.bounds });
  });

  it("lanes get the pool as parent; pool has the lower index", () => {
    const ed = mk();
    const r = applyPlan(ed, plan("#swimlane vertical, Design, Build, Ship"), { x: 0, y: 0 });
    if (!r.ok) throw new Error();
    const pool = ed.store.getShape(r.top[0]!)!;
    const lanes = ed.store.shapes().filter((s) => s.parentId === pool.id);
    expect(lanes.map((l) => (l as ShapeOf<"frame">).props.name)).toEqual(["Design", "Build", "Ship"]);
    for (const l of lanes) expect(l.index > pool.index).toBe(true);
    // A sticky dropped in a lane belongs to that lane.
    const s = ed.createSticky({ x: lanes[1]!.x + 100, y: lanes[1]!.y + 200 });
    expect(s.parentId).toBe(lanes[1]!.id);
  });

  it("links become arrows with two precise bindings at the given sides", () => {
    const ed = mk();
    applyPlan(ed, plan("#flow down, A, B"), { x: 0, y: 0 });
    const arrow = ed.store.shapes().find((s) => s.type === "arrow")!;
    const bs = ed.store.bindings().filter((b) => b.fromId === arrow.id);
    const start = bs.find((b) => b.terminal === "start")!;
    const end = bs.find((b) => b.terminal === "end")!;
    expect(start).toMatchObject({ isPrecise: true, normalizedAnchor: SIDE_ANCHORS.bottom });
    expect(end).toMatchObject({ isPrecise: true, normalizedAnchor: SIDE_ANCHORS.top });
    expect((ed.store.getShape(start.toId) as ShapeOf<"geo">).props.text).toBe("A");
    expect((ed.store.getShape(end.toId) as ShapeOf<"geo">).props.text).toBe("B");
  });

  it("top-level stickies dropped inside an existing frame become its children; top-level frames stay on the page", () => {
    const ed = mk();
    const frame: ShapeOf<"frame"> = {
      id: "shape:bigframe1", type: "frame", parentId: "page:main", index: "a0", x: -2000, y: -2000, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 4000, h: 4000, name: "Big" },
    };
    ed.store.put([frame]);
    applyPlan(ed, plan("#stickies a, b"), { x: 0, y: 0 });
    for (const s of ed.store.shapes().filter((x) => x.type === "sticky")) expect(s.parentId).toBe(frame.id);
    const r = applyPlan(ed, plan("#kanban"), { x: 0, y: 0 });
    if (!r.ok) throw new Error();
    expect(ed.store.getShape(r.top[0]!)?.parentId).toBe("page:main");
  });

  it("geo with no geo prop takes editor.styles.geo; stickies take styles.stickyColor", () => {
    const ed = mk();
    (ed as unknown as { geoKind: string }).geoKind = "hexagon";
    ed.typeStyles.sticky.color = "pink";
    applyPlan(ed, plan("#grid 1, 1, node"), { x: 0, y: 0 });
    applyPlan(ed, plan("#stickies one"), { x: 5000, y: 0 });
    const geo = ed.store.shapes().find((s) => s.type === "geo") as ShapeOf<"geo">;
    expect(geo.props.geo).toBe("hexagon");
    const st = ed.store.shapes().find((s) => s.type === "sticky") as ShapeOf<"sticky">;
    expect(st.props.color).toBe("pink");
    expect(st.props.text).toBe("one");
  });

  it("returns full and writes nothing when the board would pass MAX_RECORDS", () => {
    const ed = mk();
    Object.defineProperty(ed.store, "size", { configurable: true, get: () => MAX_RECORDS - 2 });
    expect(applyPlan(ed, plan("#grid 2, 2"), { x: 0, y: 0 })).toEqual({ ok: false, reason: "full" });
    expect(ed.store.shapes()).toHaveLength(0);
    expect(runCommandLine(ed, "#grid", { x: 0, y: 0 })).toEqual({ ok: false, message: BOARD_FULL });
  });

  it("runCommandLine returns the first parse error message and writes nothing", async () => {
    const ed = mk();
    const r = runCommandLine(ed, "#grid 3, 99", { x: 0, y: 0 });
    expect(r).toEqual({ ok: false, message: "cols: expected a number from 1 to 20, got '99'" });
    expect(ed.store.size).toBe(0);
    const ok = runCommandLine(ed, "#timeline", { x: 0, y: 0 });
    expect(ok).toMatchObject({ ok: true, noun: "a timeline" });
    await Promise.resolve();
    await Promise.resolve();
    expect(ed.getUi().toast).toMatch(/^Added a timeline \(\d+ items\)$/);
  });

  it("every command applies cleanly", () => {
    const ed = mk();
    for (const line of ["#swimlane", "#kanban cards=2", "#grid", "#table Name, Role", "#flow kind=flow", "#stickies a", "#mindmap Hub, A, B, C", "#timeline", "#matrix"]) {
      expect(runCommandLine(ed, line, { x: 0, y: 0 }).ok, line).toBe(true);
    }
  });

  it("setCommandGhost stores the box and clears with null", () => {
    const ed = mk();
    ed.setCommandGhost({ x: 1, y: 2, w: 3, h: 4 });
    expect(ed.commandGhost).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    ed.setCommandGhost(null);
    expect(ed.commandGhost).toBeNull();
  });
});
