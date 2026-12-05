import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setPlatformForTests } from "./platform";
import { kbd } from "./keymap";
import { MAX_RECORDS, type ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "./editor";
import * as cmd from "./commands";
import { arrowRoute, resolveArrowEnds } from "./arrows";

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
  setPlatformForTests(null);
  localStorage.clear();
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  editors.push(ed);
  return ed;
}

const sticky = (n: number, index: string, x = 0, y = 0, text = ""): ShapeOf<"sticky"> => ({
  id: `shape:stick${String(n).padStart(3, "0")}`, type: "sticky", parentId: "page:main", index, x, y,
  rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 100, color: "yellow", size: "m", align: "middle", text },
});
const id = (n: number) => `shape:stick${String(n).padStart(3, "0")}`;

describe("groups", () => {
  it("groups, expands and ungroups", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0"), sticky(2, "a1", 200), sticky(3, "a2", 400)]);
    ed.setSelection([id(1), id(2)]);
    cmd.group(ed);
    expect(cmd.isSingleGroup(ed)).toBe(true);
    expect(cmd.expandGroups(ed, [id(1)]).sort()).toEqual([id(1), id(2)]);
    expect(cmd.expandGroups(ed, [id(3)])).toEqual([id(3)]);
    cmd.ungroup(ed);
    expect(cmd.expandGroups(ed, [id(1)])).toEqual([id(1)]);
  });

  it("duplicates get a new group id", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0"), sticky(2, "a1", 200)]);
    ed.setSelection([id(1), id(2)]);
    cmd.group(ed);
    const g = cmd.groupIdOf(ed.store.getShape(id(1)));
    ed.duplicate();
    const copies = ed.selectedShapes();
    expect(copies).toHaveLength(2);
    const g2 = cmd.groupIdOf(copies[0]);
    expect(g2).toBeTruthy();
    expect(g2).not.toBe(g);
    expect(cmd.groupIdOf(copies[1])).toBe(g2);
  });
});

describe("lock", () => {
  it("toggles lock and protects from delete", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0")]);
    ed.setSelection([id(1)]);
    cmd.toggleLock(ed);
    expect(ed.store.getShape(id(1))!.isLocked).toBe(true);
    expect(ed.handles()).toEqual([]);
    ed.deleteSelection();
    expect(ed.store.getShape(id(1))).toBeTruthy();
    cmd.toggleLock(ed);
    expect(ed.store.getShape(id(1))!.isLocked).toBe(false);
  });
});

describe("arrange", () => {
  it("moves one step forward and back past overlapping shapes", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0"), sticky(2, "a1", 10), sticky(3, "a2", 20)]);
    ed.setSelection([id(1)]);
    cmd.shiftZ(ed, 1);
    expect(ed.zOrder()).toEqual([id(2), id(1), id(3)]);
    cmd.shiftZ(ed, 1);
    expect(ed.zOrder()).toEqual([id(2), id(3), id(1)]);
    cmd.shiftZ(ed, -1);
    expect(ed.zOrder()).toEqual([id(2), id(1), id(3)]);
  });

  it("aligns and distributes", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0", 0, 0), sticky(2, "a1", 150, 40), sticky(3, "a2", 500, 80)]);
    ed.setSelection([id(1), id(2), id(3)]);
    cmd.align(ed, "top");
    expect([1, 2, 3].map((n) => ed.store.getShape(id(n))!.y)).toEqual([0, 0, 0]);
    cmd.distribute(ed, "x");
    expect([1, 2, 3].map((n) => ed.store.getShape(id(n))!.x)).toEqual([0, 250, 500]);
    cmd.align(ed, "left");
    expect([1, 2, 3].map((n) => ed.store.getShape(id(n))!.x)).toEqual([0, 0, 0]);
  });
});

describe("style and content", () => {
  it("copies and pastes style", () => {
    const ed = mk();
    const a = sticky(1, "a0");
    a.props.color = "blue";
    ed.store.put([a, sticky(2, "a1", 200, 0, "hi")]);
    ed.setSelection([id(1)]);
    expect(cmd.hasCopiedStyle(ed)).toBe(false);
    cmd.copyStyle(ed);
    ed.setSelection([id(2)]);
    cmd.pasteStyle(ed);
    const b = ed.store.getShape(id(2)) as ShapeOf<"sticky">;
    expect(b.props.color).toBe("blue");
    expect(b.props.text).toBe("hi");
    expect(cmd.hasText(ed)).toBe(true);
    cmd.clearContent(ed);
    expect((ed.store.getShape(id(2)) as ShapeOf<"sticky">).props.text).toBe("");
  });

  it("wraps the selection in a frame", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0"), sticky(2, "a1", 200)]);
    ed.setSelection([id(1), id(2)]);
    cmd.createFrame(ed);
    const [frame] = ed.selectedShapes();
    expect(frame!.type).toBe("frame");
    expect(ed.store.getShape(id(1))!.parentId).toBe(frame!.id);
    expect(frame!.x).toBeLessThanOrEqual(-40);
  });
});

describe("csv", () => {
  it("escapes cells and blocks formulas", () => {
    expect(cmd.csvCell('a,"b"')).toBe('"a,""b"""');
    expect(cmd.csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(cmd.csvCell(-5)).toBe("-5");
  });

  it("exports rows for the selection", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0", 0, 0, "Idea, one"), sticky(2, "a1", 200)]);
    const csv = cmd.toCsv(ed, [id(1)]);
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"Idea, one"');
  });
});

describe("templates", () => {
  it("saves, lists, inserts and deletes", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a0", 0, 0, "Retro board\nmore")]);
    ed.setSelection([id(1)]);
    expect(cmd.saveTemplate(ed)).toBe(true);
    const [t] = cmd.listTemplates();
    expect(t!.name).toBe("Retro board");
    cmd.insertTemplate(ed, t!.id, { x: 1000, y: 1000 });
    const [copy] = ed.selectedShapes();
    expect(copy!.id).not.toBe(id(1));
    expect(copy!.x).toBe(950);
    cmd.deleteTemplate(t!.id);
    expect(cmd.listTemplates()).toEqual([]);
  });

  it("ignores corrupt storage", () => {
    localStorage.setItem("lilboardz.templates.v1", "{bad");
    expect(cmd.listTemplates()).toEqual([]);
    localStorage.setItem("lilboardz.templates.v1", JSON.stringify([{ id: "x", name: "n", data: '{"type":"nope"}' }]));
    expect(cmd.loadTemplate("x")).toBeNull();
  });
});

describe("links and labels", () => {
  it("builds and reads item links", () => {
    const url = cmd.itemLink("shape:abcdef12", { origin: "https://x.test", pathname: "/app/", hash: "#B" });
    expect(url).toBe("https://x.test/app/?item=shape%3Aabcdef12#B");
    expect(cmd.readItemParam("?item=shape%3Aabcdef12")).toBe("shape:abcdef12");
    expect(cmd.readItemParam("?item=<script>")).toBeNull();
  });

  it("toasts name the platform's paste key", () => {
    setPlatformForTests("mac");
    expect(kbd("edit.paste")).toBe("⌘V");
    setPlatformForTests("other");
    expect(kbd("edit.paste")).toBe("Ctrl+V");
  });

});

describe("connect", () => {
  const geo = (n: number, x: number, y: number, w = 100, h = 100): ShapeOf<"geo"> => ({
    id: id(n), type: "geo", parentId: "page:main", index: `a${n}`, x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w, h, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" },
  });
  const ready = (...shapes: ShapeOf<"geo" | "sticky">[]) => {
    const ed = mk();
    ed.setTool("select");
    ed.store.put(shapes);
    return ed;
  };
  const arrows = (ed: Editor) => ed.store.shapes().filter((s) => s.type === "arrow") as ShapeOf<"arrow">[];
  const ends = (ed: Editor, arrowId: string) =>
    Object.fromEntries(ed.bindingsOf(arrowId).map((b) => [b.terminal, { id: b.toId, at: b.normalizedAnchor, precise: b.isPrecise }]));
  const toast = (ed: Editor) => (ed as unknown as { toastMsg: string | null }).toastMsg;
  const key = (ed: Editor, k: string, o: KeyboardEventInit = {}) => ed.keymap.dispatchBoard(new KeyboardEvent("keydown", { key: k, code: `Key${k.toUpperCase()}`, cancelable: true, ...o }));

  it("two shapes side by side: one arrow, bindings right -> left, both precise", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1), id(2)]);
    const made = cmd.connectShapes(ed);
    expect(made).toHaveLength(1);
    expect(ends(ed, made[0]!)).toEqual({
      start: { id: id(1), at: { x: 1, y: 0.5 }, precise: true },
      end: { id: id(2), at: { x: 0, y: 0.5 }, precise: true },
    });
  });

  it("two stacked shapes: bindings bottom -> top", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 0, 300));
    ed.setSelection([id(1), id(2)]);
    const [a] = cmd.connectShapes(ed);
    expect(ends(ed, a!)).toMatchObject({ start: { id: id(1), at: { x: 0.5, y: 1 } }, end: { id: id(2), at: { x: 0.5, y: 0 } } });
  });

  it("click order wins when selectionOrdered is true (right shape clicked first points right-to-left)", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.pick([id(2)], "replace");
    ed.pick([id(1)], "add");
    const [a] = cmd.connectShapes(ed);
    expect(ends(ed, a!)).toMatchObject({ start: { id: id(2), at: { x: 0, y: 0.5 } }, end: { id: id(1), at: { x: 1, y: 0.5 } } });
  });

  it("unordered selection uses reading order", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(2), id(1)]);
    expect(ed.selectionOrdered).toBe(false);
    const [a] = cmd.connectShapes(ed);
    expect(ends(ed, a!)).toMatchObject({ start: { id: id(1) }, end: { id: id(2) } });
  });

  it("three shapes make a chain of two arrows, each with two bindings", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0), geo(3, 600, 0));
    ed.setSelection([id(3), id(1), id(2)]);
    const made = cmd.connectShapes(ed);
    expect(made).toHaveLength(2);
    expect(ends(ed, made[0]!)).toMatchObject({ start: { id: id(1) }, end: { id: id(2) } });
    expect(ends(ed, made[1]!)).toMatchObject({ start: { id: id(2) }, end: { id: id(3) } });
    expect(toast(ed)).toBe("Connected 3 shapes");
  });

  it("existing A->B is skipped: nothing written, existing arrow selected, toast \"Already connected\"", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1), id(2)]);
    const [first] = cmd.connectShapes(ed);
    const undo = ed.store.undoManager.undoStack.length;
    ed.setSelection([id(1), id(2)]);
    expect(cmd.connectShapes(ed)).toEqual([]);
    expect(arrows(ed)).toHaveLength(1);
    expect([...ed.selection]).toEqual([first]);
    expect(toast(ed)).toBe("Already connected");
    expect(ed.store.undoManager.undoStack.length).toBe(undo);
  });

  it("existing B->A is skipped the same way", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.pick([id(2)], "replace");
    ed.pick([id(1)], "add");
    const [first] = cmd.connectShapes(ed);
    ed.pick([id(1)], "replace");
    ed.pick([id(2)], "add");
    expect(cmd.connectShapes(ed)).toEqual([]);
    expect([...ed.selection]).toEqual([first]);
  });

  it("chain with one existing pair creates only the missing arrow", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0), geo(3, 600, 0));
    ed.setSelection([id(1), id(2)]);
    cmd.connectShapes(ed);
    ed.setSelection([id(1), id(2), id(3)]);
    const made = cmd.connectShapes(ed);
    expect(made).toHaveLength(1);
    expect(ends(ed, made[0]!)).toMatchObject({ start: { id: id(2) }, end: { id: id(3) } });
    expect(arrows(ed)).toHaveLength(2);
  });

  it("arrows and draw shapes in the selection are ignored", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1), id(2)]);
    const [a] = cmd.connectShapes(ed);
    ed.store.put([{
      id: "shape:pen00001", type: "draw", parentId: "page:main", index: "a9", x: 0, y: 500, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { points: [[0, 0, 0.5], [50, 50, 0.5]], color: "black", size: "m", isHighlighter: false, isComplete: true },
    }]);
    ed.setSelection([a!, "shape:pen00001", id(1)]);
    expect(cmd.canConnect(ed)).toBe(false);
    ed.setSelection([a!, "shape:pen00001", id(1), id(2)]);
    expect(cmd.connectNodes(ed).map((n) => n.id)).toEqual([id(1), id(2)]);
  });

  it("a group counts as one node and attaches at its nearest member", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 0, 300), geo(3, 600, 300));
    ed.setSelection([id(1), id(2)]);
    cmd.group(ed);
    ed.setSelection([id(1), id(2), id(3)]);
    expect(cmd.connectNodes(ed)).toHaveLength(2);
    const made = cmd.connectShapes(ed);
    expect(made).toHaveLength(1);
    expect(ends(ed, made[0]!)).toMatchObject({ start: { id: id(2), at: { x: 1, y: 0.5 } }, end: { id: id(3), at: { x: 0, y: 0.5 } } });
  });

  it("a lone selected member of a group keeps its own box and rotation", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 0, 300), geo(3, 600, 0));
    ed.setSelection([id(1), id(2)]);
    cmd.group(ed);
    ed.store.update(id(1), { rotation: Math.PI / 2 });
    ed.setSelection([id(1), id(3)]);
    const node = cmd.connectNodes(ed).find((n) => n.id === id(1));
    expect(node?.rotation).toBeCloseTo(Math.PI / 2);
    expect(node?.members.map((m) => m.id)).toEqual([id(1)]);
  });

  it("a single selected group connects its members", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1), id(2)]);
    cmd.group(ed);
    expect(cmd.connectShapes(ed)).toHaveLength(1);
  });

  it("a frame is skipped when its children are selected", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.store.put([{
      id: "shape:frame001", type: "frame", parentId: "page:main", index: "a0", x: -50, y: -50, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 600, h: 300, name: "F" },
    }]);
    ed.store.update(id(1), { parentId: "shape:frame001" });
    ed.setSelection(["shape:frame001", id(1), id(2)]);
    expect(cmd.connectNodes(ed).map((n) => n.id)).toEqual([id(1), id(2)]);
  });

  it("locked shapes can be connected", () => {
    const ed = ready({ ...geo(1, 0, 0), isLocked: true }, geo(2, 300, 0));
    ed.setSelection([id(1), id(2)]);
    expect(cmd.connectShapes(ed)).toHaveLength(1);
  });

  it("one undo removes all arrows and bindings; redo restores them", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0), geo(3, 600, 0));
    ed.setSelection([id(1), id(2), id(3)]);
    cmd.connectShapes(ed);
    expect(ed.store.bindings()).toHaveLength(4);
    ed.undo();
    expect(arrows(ed)).toHaveLength(0);
    expect(ed.store.bindings()).toHaveLength(0);
    ed.redo();
    expect(arrows(ed)).toHaveLength(2);
    expect(ed.store.bindings()).toHaveLength(4);
  });

  it("arrow uses editor.styles (kind elbow, dashed, color)", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    Object.assign(ed.styles, { kind: "elbow", dash: "dashed", color: "red" });
    ed.setSelection([id(1), id(2)]);
    cmd.connectShapes(ed);
    expect(arrows(ed)[0]!.props).toMatchObject({ kind: "elbow", dash: "dashed", color: "red", bend: 0, text: "" });
  });

  it("new arrows are selected afterwards", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0), geo(3, 600, 0));
    ed.setSelection([id(1), id(2), id(3)]);
    const made = cmd.connectShapes(ed);
    expect([...ed.selection]).toEqual(made);
  });

  it("canConnect is false with one shape, with tool != select, while editing text, and above MAX_CONNECT_NODES", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1)]);
    expect(cmd.canConnect(ed)).toBe(false);
    ed.setSelection([id(1), id(2)]);
    expect(cmd.canConnect(ed)).toBe(true);
    ed.textEditor.start(id(1));
    expect(cmd.canConnect(ed)).toBe(false);
    ed.textEditor.stop();
    ed.setTool("hand");
    ed.setTool("select");
    ed.setSelection([id(1), id(2)]);
    ed.tool = "geo";
    expect(cmd.canConnect(ed)).toBe(false);
    ed.tool = "select";
    const many = Array.from({ length: 101 }, (_, i) => geo(100 + i, i * 150, 1000));
    ed.store.put(many);
    ed.setSelection(many.map((s) => s.id));
    expect(cmd.canConnect(ed)).toBe(false);
    expect(cmd.connectShapes(ed)).toEqual([]);
    expect(toast(ed)).toBe("Select up to 100 shapes to connect.");
    (ed as unknown as { toastMsg: string | null }).toastMsg = null;
    expect(key(ed, "l")).toBe(true);
    expect(toast(ed)).toBe("Select up to 100 shapes to connect.");
    expect(arrows(ed)).toHaveLength(0);
  });

  it("L runs connect with 2 shapes; L is not handled with 1 shape; Mod+Shift+L still locks; Shift+L and Alt+L are not connect", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1)]);
    expect(key(ed, "l")).toBe(false);
    ed.setSelection([id(1), id(2)]);
    expect(key(ed, "l", { shiftKey: true })).toBe(false);
    expect(key(ed, "l", { altKey: true })).toBe(false);
    expect(key(ed, "l", { repeat: true })).toBe(true); // held key: swallowed, does not connect
    expect(arrows(ed)).toHaveLength(0);
    expect(key(ed, "l")).toBe(true);
    expect(arrows(ed)).toHaveLength(1);
    ed.setSelection([id(1), id(2)]);
    expect(key(ed, "L", { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(ed.store.getShape(id(1))!.isLocked).toBe(true);
    expect(arrows(ed)).toHaveLength(1);
  });

  it("refuses and toasts when the board would pass MAX_RECORDS", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 0));
    ed.setSelection([id(1), id(2)]);
    Object.defineProperty(ed.store, "size", { configurable: true, get: () => MAX_RECORDS - 2 });
    expect(cmd.connectShapes(ed)).toEqual([]);
    expect(toast(ed)).toBe("This board is full.");
    expect(arrows(ed)).toHaveLength(0);
  });

  it("facing-side bindings on an elbow resolve to a route with no backtracking", () => {
    const ed = ready(geo(1, 0, 0), geo(2, 300, 80));
    ed.styles.kind = "elbow";
    ed.setSelection([id(1), id(2)]);
    const [a] = cmd.connectShapes(ed);
    const arrow = ed.store.getShape(a!) as ShapeOf<"arrow">;
    const e = resolveArrowEnds(arrow, ed.bindingsOf(a!), (sid) => {
      const s = ed.store.getShape(sid);
      return s ? ed.geom(s) : null;
    });
    expect(e.da).toEqual({ x: 1, y: 0 });
    expect(e.db).toEqual({ x: -1, y: 0 });
    const route = arrowRoute("elbow", e.a, e.b, 0, e.da, e.db, e.boxes);
    expect([2, 4]).toContain(route.length);
    for (let i = 1; i < route.length; i++) expect(route[i]!.x).toBeGreaterThanOrEqual(route[i - 1]!.x);
  });
});

describe("selection queries", () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { cancelable: true, ...init });
  const geo = (n: number, kind: string, extra: Partial<ShapeOf<"geo">> = {}): ShapeOf<"geo"> => ({
    id: id(n), type: "geo", parentId: "page:main", index: `a${n}`, x: n * 200, y: 0,
    rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 100, h: 100, geo: kind, color: "black", fill: "none", dash: "solid", size: "m", align: "middle", text: "" },
    ...extra,
  } as ShapeOf<"geo">);

  it("Mod+Shift+A inverts and skips locked and hidden shapes", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a1"), sticky(2, "a2", 200), { ...sticky(3, "a3", 400), isLocked: true }, sticky(4, "a4", 600)]);
    ed.setHidden((s) => s.id === id(4));
    ed.setSelection([id(1)]);
    expect(ed.keymap.dispatchBoard(key({ key: "A", code: "KeyA", ctrlKey: true, shiftKey: true }))).toBe(true);
    expect([...ed.selection]).toEqual([id(2)]);
    expect(ed.selectionOrdered).toBe(false);
  });

  it("Mod+Alt+A selects the same geo kind only", () => {
    const ed = mk();
    ed.store.put([geo(1, "rectangle"), geo(2, "ellipse"), geo(3, "rectangle"), geo(4, "rectangle", { isLocked: true }), sticky(5, "a5", 1000)]);
    ed.setSelection([id(1)]);
    setPlatformForTests("mac");
    expect(ed.keymap.dispatchBoard(key({ key: "å", code: "KeyA", metaKey: true, altKey: true }))).toBe(true);
    expect([...ed.selection].sort()).toEqual([id(1), id(3)]);
    ed.setSelection([]);
    cmd.selectSameType(ed); // nothing selected: no-op
    expect(ed.selection.size).toBe(0);
  });

  it("selectSameType: no duplicates; a locked seed names a kind; locked or hidden group members stay out", () => {
    const ed = mk();
    ed.store.put([
      geo(1, "rectangle", { isLocked: true }),
      geo(2, "rectangle"),
      geo(3, "rectangle", { meta: { groupId: "g" } }),
      geo(4, "ellipse", { meta: { groupId: "g" }, isLocked: true }),
      geo(5, "ellipse", { meta: { groupId: "g" } }),
      geo(6, "ellipse", { meta: { groupId: "g" } }),
    ]);
    ed.setHidden((s) => s.id === id(6));
    ed.setSelection([id(1), id(2)]);
    const spy = vi.spyOn(ed, "setSelection");
    cmd.selectSameType(ed);
    const arg = [...(spy.mock.calls[0]![0] as Iterable<string>)];
    expect(new Set(arg).size).toBe(arg.length);
    expect(arg.sort()).toEqual([id(2), id(3), id(5)]);
    expect([...ed.selection].sort()).toEqual([id(2), id(3), id(5)]);
  });

  it("Mod+A still selects all; key \"a\" with code \"KeyQ\" (AZERTY) works", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a1"), sticky(2, "a2", 200)]);
    expect(ed.keymap.dispatchBoard(key({ key: "a", code: "KeyQ", ctrlKey: true }))).toBe(true);
    expect(ed.selection.size).toBe(2);
  });

  it("Mod+Alt+Shift+A does nothing", () => {
    const ed = mk();
    ed.store.put([sticky(1, "a1"), sticky(2, "a2", 200)]);
    ed.setSelection([id(1)]);
    expect(ed.keymap.dispatchBoard(key({ key: "A", code: "KeyA", ctrlKey: true, altKey: true, shiftKey: true }))).toBe(false);
    expect([...ed.selection]).toEqual([id(1)]);
  });

  it("selectFrameContents picks direct children, expands groups, skips locked", () => {
    const ed = mk();
    const frame: ShapeOf<"frame"> = {
      id: "shape:frame0001", type: "frame", parentId: "page:main", index: "a0", x: -50, y: -50,
      rotation: 0, opacity: 1, isLocked: false, meta: {}, props: { w: 2000, h: 500, name: "F" },
    };
    const inF = (s: ShapeOf<"sticky">) => ({ ...s, parentId: frame.id });
    ed.store.put([
      frame,
      inF(sticky(1, "a1")),
      inF({ ...sticky(2, "a2", 200), meta: { groupId: "g" } }),
      { ...sticky(3, "a3", 3000), meta: { groupId: "g" } }, // outside, same group
      inF({ ...sticky(4, "a4", 400), isLocked: true }),
      sticky(5, "a5", 5000),
    ]);
    expect(cmd.hasFrameSelected(ed)).toBe(false);
    ed.setSelection([frame.id]);
    expect(cmd.hasFrameSelected(ed)).toBe(true);
    cmd.selectFrameContents(ed);
    expect([...ed.selection].sort()).toEqual([id(1), id(2), id(3)]);
  });
});
