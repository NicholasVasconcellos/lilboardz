import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { META_MAP, getTheme, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import { registerPack, unregisterPack } from "@open-board/shapes";
import { BoardStore } from "../store";
import { StyleDefaultsStore } from "../prefs/styleDefaults";
import { Editor, type PointerInfo } from "./editor";
import { setActiveTheme } from "./theme";
import { ArrowCreateInteraction, DrawInteraction, buildBoxShape, defaultBox } from "./tools";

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
  setActiveTheme(getTheme("classic"));
});

function mk(user = new StyleDefaultsStore(null)) {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el, { styleDefaults: user });
  editors.push(ed);
  return ed;
}

const ptr = (x: number, y: number): PointerInfo => ({
  screen: { x, y }, page: { x, y }, shift: false, alt: false, mod: false, toggle: false, button: 0,
  pointerType: "mouse", pressure: 0.5, coalesced: [],
});

const base = (id: string, index = "a0") => ({ id, parentId: "page:main", index, x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {} });
const sticky = (id: string, props: Partial<ShapeOf<"sticky">["props"]> = {}, index = "a0"): ShapeOf<"sticky"> => ({
  ...base(id, index), type: "sticky", props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hello", ...props },
});
const geo = (id: string, props: Partial<ShapeOf<"geo">["props"]> = {}, index = "a1"): ShapeOf<"geo"> => ({
  ...base(id, index), type: "geo",
  props: { w: 100, h: 60, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "t", ...props },
});
const arrow = (id: string, props: Partial<ShapeOf<"arrow">["props"]> = {}, index = "a2"): ShapeOf<"arrow"> => ({
  ...base(id, index), type: "arrow",
  props: { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "", ...props },
});

/** Create an arrow with the arrow tool; returns its props. */
function drawArrow(ed: Editor): ShapeOf<"arrow">["props"] {
  ed.setTool("arrow");
  const it = new ArrowCreateInteraction(ed, ptr(5000, 5000));
  it.move(ptr(5100, 5000));
  it.move(ptr(5200, 5000));
  it.up();
  const a = ed.store.shapes().filter((s) => s.type === "arrow").pop() as ShapeOf<"arrow">;
  return a.props;
}
const newGeo = (ed: Editor, opts?: Parameters<Editor["createGeo"]>[2]) => ed.createGeo("rectangle", { x: 0, y: 0 }, opts).props;

describe("default styles: precedence", () => {
  it("built-in < theme < board < device < last used < explicit", () => {
    const user = new StyleDefaultsStore(null);
    const ed = mk(user);
    expect(newGeo(ed)).toMatchObject({ color: "black", fill: "white", dash: "solid" });
    expect(newGeo(ed).strokeWidth).toBeUndefined();

    ed.applyTheme("glass");
    expect(newGeo(ed)).toMatchObject({ color: "blue", fill: "semi", strokeWidth: 2 });

    ed.store.setStyleDefaults({ arrow: { kind: "elbow" }, geo: { fill: "solid" } });
    expect(drawArrow(ed).kind).toBe("elbow");
    expect(newGeo(ed).fill).toBe("solid");

    user.set({ arrow: { kind: "curved" } });
    expect(drawArrow(ed).kind).toBe("curved");

    ed.setSelection([]);
    ed.setTool("arrow");
    ed.setStyle("kind", "straight");
    expect(drawArrow(ed).kind).toBe("straight");

    expect(newGeo(ed, { color: "red" }).color).toBe("red");
  });

  it("a theme switch, local or remote, keeps device defaults", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ sticky: { color: "pink" } });
    const ed = mk(user);
    expect(ed.createSticky({ x: 0, y: 0 }).props.color).toBe("pink");
    ed.applyTheme("dark");
    expect(ed.createSticky({ x: 0, y: 0 }).props.color).toBe("pink");
    ed.store.doc.getMap(META_MAP).set("theme", "glass"); // as a peer would
    expect(ed.createSticky({ x: 0, y: 0 }).props.color).toBe("pink");
  });

  it("renaming the board keeps last-used styles; new board defaults reset them", () => {
    const ed = mk();
    ed.setTool("sticky");
    ed.setStyle("color", "green");
    ed.store.setName("Renamed");
    expect(ed.createSticky({ x: 0, y: 0 }).props.color).toBe("green");
    ed.store.setStyleDefaults({ sticky: { color: "violet" } });
    expect(ed.createSticky({ x: 0, y: 0 }).props.color).toBe("violet");
  });

  it("each type keeps its own styles", () => {
    const ed = mk();
    ed.setTool("sticky");
    ed.setStyle("color", "pink");
    expect(newGeo(ed).color).toBe("black");
    ed.setTool("arrow");
    ed.setStyle("size", "xl");
    expect(drawArrow(ed).size).toBe("xl");
    ed.setTool("text");
    expect(ed.styleProps("text").size).toBe("m");
    expect(ed.styleProps("draw").color).toBe("black");
  });

  it("context-bar edits are remembered for that type only", () => {
    const ed = mk();
    ed.store.put([geo("shape:geo00001")]);
    ed.setSelection(["shape:geo00001"]);
    ed.setProps({ dash: "dashed", fontSize: 40 }, ["geo"]);
    ed.setSelection([]);
    expect(newGeo(ed).dash).toBe("dashed");
    expect(newGeo(ed).fontSize).toBeUndefined();
    expect(drawArrow(ed).dash).toBe("solid");
  });

  it("a border color picked on a no-border theme gives new shapes a border too", () => {
    const ed = mk();
    ed.applyTheme("3d");
    expect(newGeo(ed).strokeWidth).toBe(0);
    ed.store.put([geo("shape:geo00001")]);
    ed.setSelection(["shape:geo00001"]);
    ed.setProps({ color: "red", strokeWidth: undefined }, ["geo"]);
    ed.setSelection([]);
    expect(newGeo(ed).strokeWidth).toBeUndefined();
    expect(newGeo(ed).color).toBe("red");
  });

  it("a Shape tool color colors the whole new shape, even where the theme sets a fill color", () => {
    const ed = mk();
    ed.applyTheme("3d");
    ed.setTool("geo");
    ed.setStyle("color", "red");
    expect(newGeo(ed)).toMatchObject({ color: "red" });
    expect(newGeo(ed).fillColor).toBeUndefined();
  });

  it("style edits on locked objects only don't change the defaults", () => {
    const ed = mk();
    ed.store.put([{ ...sticky("shape:stk00001"), isLocked: true }]);
    ed.setSelection(["shape:stk00001"]);
    ed.setStyle("size", "xl");
    ed.setSelection([]);
    expect(ed.typeStyles.geo.size).toBe("m");
    expect(ed.typeStyles.sticky.size).toBe("m");
  });
});

describe("default styles: creation paths", () => {
  it("createGeo takes the theme's border width and fill color", () => {
    const ed = mk();
    ed.applyTheme("glass");
    expect(newGeo(ed).strokeWidth).toBe(2);
    ed.applyTheme("3d");
    expect(newGeo(ed)).toMatchObject({ fillColor: "light-blue", strokeWidth: 0 });
    expect(newGeo(ed, { color: "red" }).fillColor).toBeUndefined();
  });

  it("hover-dot connectors use the arrow defaults", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ arrow: { kind: "elbow", color: "red", arrowheadStart: "dot" } });
    const ed = mk(user);
    ed.store.put([geo("shape:geo00001")]);
    ed.quickCreate("shape:geo00001", "right");
    const a = ed.store.shapes().find((s) => s.type === "arrow") as ShapeOf<"arrow">;
    expect(a.props).toMatchObject({ kind: "elbow", color: "red", arrowheadStart: "dot", arrowheadEnd: "arrow", bend: 0 });
  });

  it("the default sticky size is used everywhere", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ sticky: { w: 300, h: 120 } });
    const ed = mk(user);
    expect(ed.createSticky({ x: 0, y: 0 }).props).toMatchObject({ w: 300, h: 120 });
    const box = defaultBox(ed, "sticky", { x: 0, y: 0 });
    expect(box).toMatchObject({ w: 300, h: 120, x: -150, y: -60 });
    const rec = buildBoxShape(ed, "sticky", box, false, ed.baseShape(0, 0)) as ShapeOf<"sticky">;
    expect(rec.props).toMatchObject({ w: 300, h: 120 });
    ed.pasteLines("a\nb");
    const pasted = ed.store.shapes().filter((s) => s.type === "sticky" && (s.props as { text: string }).text) as ShapeOf<"sticky">[];
    expect(pasted.map((s) => [s.props.w, s.props.h])).toEqual([[300, 120], [300, 120]]);
    expect(pasted[1]!.x - pasted[0]!.x).toBe(320);
  });

  it("pen strokes use the pen defaults", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ draw: { color: "green", size: "xl" } });
    const ed = mk(user);
    ed.setTool("draw");
    new DrawInteraction(ed, ptr(0, 0));
    const d = ed.store.shapes().find((s) => s.type === "draw") as ShapeOf<"draw">;
    expect(d.props).toMatchObject({ color: "green", size: "xl" });
  });

  it("a default shape size applies to the default kind only; a missing pack kind falls back", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ geo: { w: 300, h: 50 } });
    const ed = mk(user);
    expect(ed.geoSize("rectangle")).toEqual([300, 50]);
    expect(ed.geoSize("ellipse")).not.toEqual([300, 50]);
    expect(defaultBox(ed, "geo", { x: 0, y: 0 })).toMatchObject({ w: 300, h: 50 });
    user.set({ geo: { geo: "nopack/nothing" } });
    expect(ed.styles.geo).toBe("rectangle");
  });

  it("a board size for one kind does not apply to the device's kind", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ geo: { geo: "triangle" } });
    const ed = mk(user);
    ed.store.setStyleDefaults({ geo: { geo: "ellipse", w: 300, h: 200 } });
    expect(ed.styles.geo).toBe("triangle");
    expect(ed.geoSize("triangle")).not.toEqual([300, 200]);
    expect(ed.geoSize("ellipse")).not.toEqual([300, 200]);
  });

  it("the Shape tool takes a default pack kind once the pack loads", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ geo: { geo: "latepack/blob" } });
    const ed = mk(user);
    expect(ed.styles.geo).toBe("rectangle");
    try {
      registerPack({ id: "latepack", label: "Late", shapes: [{ id: "blob", label: "Blob", viewBox: [10, 10], path: "M0 0 L10 0 L10 10 Z" }] });
      expect(ed.styles.geo).toBe("latepack/blob");
      expect(ed.stylesChanged("geo")).toBe(false);
    } finally {
      unregisterPack("latepack");
    }
  });

  it("a late pack does not replace a kind the user picked on the armed Shape tool", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ geo: { geo: "latepack/blob" } });
    const ed = mk(user);
    ed.setTool("geo", "rectangle");
    try {
      registerPack({ id: "latepack", label: "Late", shapes: [{ id: "blob", label: "Blob", viewBox: [10, 10], path: "M0 0 L10 0 L10 10 Z" }] });
      expect(ed.styles.geo).toBe("rectangle");
    } finally {
      unregisterPack("latepack");
    }
  });
});

describe("default styles: set from selection", () => {
  it("captures a single sticky's look and size, never its text", () => {
    const ed = mk();
    ed.store.put([sticky("shape:stk00001", { color: "pink", w: 260, h: 180, align: "start" })]);
    ed.setSelection(["shape:stk00001"]);
    const d = ed.captureDefaults();
    expect(d).toEqual({ sticky: { color: "pink", size: "m", align: "start", w: 260, h: 180 } });
  });

  it("skips values that differ and sizes of several objects", () => {
    const ed = mk();
    ed.store.put([sticky("shape:stk00001", { color: "pink" }), sticky("shape:stk00002", { color: "green" }, "a1")]);
    ed.setSelection(["shape:stk00001", "shape:stk00002"]);
    expect(ed.captureDefaults()).toEqual({ sticky: { size: "m", align: "middle" } });
  });

  it("captures each type in a mixed selection separately", () => {
    const ed = mk();
    ed.store.put([
      geo("shape:geo00001", { fill: "solid", color: "blue", font: "serif" }),
      arrow("shape:arr00001", { dash: "dashed", kind: "elbow" }),
      arrow("shape:arr00002", { dash: "dotted", kind: "elbow" }, "a3"),
    ]);
    ed.setSelection(["shape:geo00001", "shape:arr00001", "shape:arr00002"]);
    const d = ed.captureDefaults();
    expect(d.geo).toEqual({ geo: "rectangle", color: "blue", fill: "solid", dash: "solid", size: "m", align: "middle", w: 100, h: 60, font: "serif" });
    expect(d.arrow).toEqual({ color: "black", size: "m", kind: "elbow", arrowheadStart: "none", arrowheadEnd: "arrow" });
  });

  it("leaves out fonts not set on the object; arrows without a kind count as straight", () => {
    const ed = mk();
    ed.store.put([geo("shape:geo00001"), arrow("shape:arr00001")]);
    ed.setSelection(["shape:geo00001", "shape:arr00001"]);
    const d = ed.captureDefaults();
    expect(d.geo?.font).toBeUndefined();
    expect(d.arrow?.kind).toBe("straight");
  });

  it("saves the fill color and border a shape shows where the theme would set others", () => {
    const ed = mk();
    ed.applyTheme("3d");
    // Made on another theme, or its border turned back on: no fillColor, no strokeWidth.
    ed.store.put([geo("shape:geo00001", { color: "red", fill: "solid", size: "l" })]);
    ed.setSelection(["shape:geo00001"]);
    expect(ed.captureDefaults().geo).toMatchObject({ color: "red", fillColor: "red", strokeWidth: 5 });
    // On classic nothing below sets them, so nothing extra is saved.
    ed.applyTheme("classic");
    ed.setSelection(["shape:geo00001"]);
    const d = ed.captureDefaults().geo!;
    expect(d.fillColor).toBeUndefined();
    expect(d.strokeWidth).toBeUndefined();
  });

  it("a new default kind without a size drops the size saved for the old kind", () => {
    const user = new StyleDefaultsStore(null);
    const ed = mk(user);
    ed.store.put([geo("shape:geo00001", { w: 300, h: 40 })]);
    ed.setSelection(["shape:geo00001"]);
    ed.setSelectionAsDefault("device");
    ed.setSelectionAsDefault("board");
    expect(user.get().geo).toMatchObject({ geo: "rectangle", w: 300, h: 40 });
    ed.store.put([geo("shape:geo00002", { geo: "ellipse" }, "a2"), geo("shape:geo00003", { geo: "ellipse" }, "a3")]);
    ed.setSelection(["shape:geo00002", "shape:geo00003"]);
    ed.setSelectionAsDefault("device");
    ed.setSelectionAsDefault("board");
    for (const d of [user.get().geo!, ed.store.getStyleDefaults().geo!]) {
      expect(d.geo).toBe("ellipse");
      expect(d.w).toBeUndefined();
      expect(d.h).toBeUndefined();
    }
  });

  it("nothing to save: returns false and says why", () => {
    const ed = mk();
    ed.store.put([{ ...base("shape:frm00001"), type: "frame", props: { w: 100, h: 100, name: "F" } } as ShapeRecord]);
    ed.setSelection(["shape:frm00001"]);
    expect(ed.canSetDefault()).toBe(false);
    expect(ed.setSelectionAsDefault("device")).toBe(false);
  });

  it("device scope writes the device store; board scope merges into the board", async () => {
    const user = new StyleDefaultsStore(null);
    const ed = mk(user);
    ed.store.setStyleDefaults({ arrow: { kind: "curved" } });
    ed.store.put([sticky("shape:stk00001", { color: "pink" })]);
    ed.setSelection(["shape:stk00001"]);
    expect(ed.canSetDefault()).toBe(true);
    expect(ed.setSelectionAsDefault("device")).toBe(true);
    expect(user.get().sticky).toMatchObject({ color: "pink", w: 200, h: 200 });
    expect(ed.setSelectionAsDefault("board")).toBe(true);
    expect(ed.store.getStyleDefaults()).toMatchObject({ arrow: { kind: "curved" }, sticky: { color: "pink" } });
    await new Promise((r) => setTimeout(r, 0));
    // The device value equals the board value: nothing is shadowed.
    expect(ed.getUi().toast).toMatch(/on this board will look like this/);
    user.set({ sticky: { color: "green" } });
    expect(ed.setSelectionAsDefault("board")).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(ed.getUi().toast).toMatch(/still applies on this device/);
  });

  it("reset returns to the defaults", () => {
    const user = new StyleDefaultsStore(null);
    user.set({ sticky: { color: "pink" } });
    const ed = mk(user);
    ed.setTool("sticky");
    ed.setStyle("color", "green");
    expect(ed.stylesChanged("sticky")).toBe(true);
    ed.resetStyles("sticky");
    expect(ed.stylesChanged("sticky")).toBe(false);
    expect(ed.createSticky({ x: 0, y: 0 }).props.color).toBe("pink");
    ed.setStyle("color", "green");
    ed.resetStyles();
    expect(ed.typeStyles.sticky.color).toBe("pink");
  });
});
