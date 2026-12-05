import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "./editor";
import * as cmd from "./commands";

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
  cmd.setMacForTests(null);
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

  it("formats shortcuts per platform", () => {
    cmd.setMacForTests(true);
    expect(cmd.shortcutLabel(["mod", "alt", "shift", "C"])).toBe("⌘⌥⇧C");
    cmd.setMacForTests(false);
    expect(cmd.shortcutLabel(["mod", "alt", "shift", "C"])).toBe("Ctrl+Alt+Shift+C");
    expect(cmd.shortcutLabel(["mod", "Backspace"])).toBe("Ctrl+Backspace");
  });
});
