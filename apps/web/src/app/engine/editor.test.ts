import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor, INDEX_SOFT_MAX, type PointerInfo } from "./editor";
import { getTheme } from "@open-board/schema";
import { ARROW_GAP } from "./arrows";
import { distToPolyline } from "./geom";
import { surfaceOutline } from "./render";
import { setActiveTheme } from "./theme";
import type { Vec } from "./camera";
import * as hover from "./hover";
import { exportSvg } from "./export";
import { ArrowCreateInteraction, ArrowHandleInteraction, TranslateInteraction } from "./tools";
import { align } from "./commands";

// Record what the overlay hands to the hover painter.
vi.mock("./hover", async (orig) => {
  const m = await orig<typeof import("./hover")>();
  return { ...m, drawHover: vi.fn() };
});

// jsdom has no 2D canvas or ResizeObserver; the engine only needs no-op stand-ins.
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

const sticky = (id: string, index: string, x = 0): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "" },
});

const ptr = (x: number, y: number): PointerInfo => ({
  screen: { x, y }, page: { x, y }, shift: false, alt: false, mod: false, toggle: false, button: 0,
  pointerType: "mouse", pressure: 0.5, coalesced: [],
});

describe("interaction rollback", () => {
  it("cancelling a drag that wrote nothing keeps the previous action", () => {
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01", "a0")]);
    ed.store.update("shape:aaaaaa01", { x: 50 }); // the user's previous action
    ed.setSelection(["shape:aaaaaa01"]);
    const it = new TranslateInteraction(ed, ptr(10, 10));
    ed.interaction = it;
    it.move(ptr(10, 10)); // zero delta: no-op write, no undo item
    it.move(ptr(10, 10));
    ed.cancelInteraction();
    expect(ed.store.getShape("shape:aaaaaa01")?.x).toBe(50);
    expect(ed.store.undoManager.undoStack.length).toBe(2);
  });

  it("cancelling a drag rolls back only the drag", () => {
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01", "a0")]);
    ed.store.update("shape:aaaaaa01", { x: 50 });
    ed.setSelection(["shape:aaaaaa01"]);
    const it = new TranslateInteraction(ed, ptr(0, 0));
    ed.interaction = it;
    it.move(ptr(30, 0));
    it.move(ptr(60, 0));
    expect(ed.store.getShape("shape:aaaaaa01")?.x).toBe(110);
    ed.cancelInteraction();
    expect(ed.store.getShape("shape:aaaaaa01")?.x).toBe(50);
    expect(ed.store.canRedo()).toBe(false);
  });

  it("undo during a drag cancels the drag without undoing the step before it", () => {
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01", "a0")]);
    ed.store.update("shape:aaaaaa01", { x: 50 });
    ed.setSelection(["shape:aaaaaa01"]);
    const it = new TranslateInteraction(ed, ptr(0, 0));
    ed.interaction = it;
    it.move(ptr(30, 0));
    ed.undo();
    expect(ed.interaction).toBeNull();
    expect(ed.store.getShape("shape:aaaaaa01")?.x).toBe(50);
  });
});

describe("drag reparenting", () => {
  it("dragging a shape into a frame still reparents it, and out again", () => {
    const ed = mk();
    ed.store.put([
      { id: "shape:frame001", type: "frame", parentId: "page:main", index: "a0", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {}, props: { w: 600, h: 600, name: "F" } },
      sticky("shape:aaaaaa01", "a1", 1000),
    ]);
    ed.setSelection(["shape:aaaaaa01"]);
    let it = new TranslateInteraction(ed, ptr(0, 0));
    ed.interaction = it;
    it.move(ptr(-900, 100));
    it.up();
    ed.interaction = null;
    expect(ed.store.getShape("shape:aaaaaa01")?.parentId).toBe("shape:frame001");
    it = new TranslateInteraction(ed, ptr(0, 0));
    ed.interaction = it;
    it.move(ptr(900, 0));
    it.up();
    expect(ed.store.getShape("shape:aaaaaa01")?.parentId).toBe("page:main");
  });
});

describe("z-order keys", () => {
  it("rebalances instead of growing keys past the cap", () => {
    const ed = mk();
    // A board whose top key is already long (e.g. after many inserts).
    const long = "a0" + "V".repeat(INDEX_SOFT_MAX);
    ed.store.put([sticky("shape:aaaaaa01", "a0"), sticky("shape:aaaaaa02", long)]);
    const [k] = ed.indexAbove(1);
    expect(k!.length).toBeLessThanOrEqual(INDEX_SOFT_MAX);
    const a = ed.store.getShape("shape:aaaaaa01")!.index;
    const b = ed.store.getShape("shape:aaaaaa02")!.index;
    expect(a < b && b < k!).toBe(true);
    expect(b.length).toBeLessThanOrEqual(INDEX_SOFT_MAX);
  });

  it("keeps keys short over many bring-to-front / send-to-back cycles", () => {
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01", "a0"), sticky("shape:aaaaaa02", "a1"), sticky("shape:aaaaaa03", "a2")]);
    for (let i = 0; i < 400; i++) {
      ed.setSelection([`shape:aaaaaa0${(i % 3) + 1}`]);
      if (i % 2) ed.bringToFront();
      else ed.sendToBack();
    }
    for (const s of ed.store.shapes()) expect(s.index.length).toBeLessThanOrEqual(INDEX_SOFT_MAX);
    expect(ed.store.shapes()).toHaveLength(3);
  });

  it("reports rejected records with a toast", async () => {
    const ed = mk();
    ed.store.put([{ ...sticky("shape:aaaaaa01", "a0"), index: "x".repeat(65) }]);
    await Promise.resolve();
    expect(ed.getUi().toast).toMatch(/couldn't be saved/);
  });
});

describe("quick-create", () => {
  const geo = (id: string, x = 0): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 100, h: 60, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "hi" },
  });

  it("adds an empty copy beside the shape, joined by a bound arrow, in one undo step", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01")]);
    const before = ed.store.undoManager.undoStack.length;
    const id = ed.quickCreate("shape:aaaaaa01", "right")!;
    const s = ed.store.getShape(id)!;
    expect(s.type).toBe("geo");
    expect(s.x).toBe(180);
    expect(s.y).toBe(0);
    expect((s.props as { text: string }).text).toBe("");
    expect((s.props as { fill: string }).fill).toBe("white");
    const arrow = ed.store.shapes().find((x) => x.type === "arrow")!;
    const ends = ed.bindingsOf(arrow.id).map((b) => [b.terminal, b.toId]).sort();
    expect(ends).toEqual([["end", id], ["start", "shape:aaaaaa01"]]);
    expect([...ed.selection]).toEqual([id]);
    ed.textEditor.stop();
    expect(ed.store.undoManager.undoStack.length).toBe(before + 1);
    ed.undo();
    expect(ed.store.shapes().length).toBe(1);
  });

  it("quickCreate arrow follows the current styles", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01")]);
    Object.assign(ed.styles, { kind: "elbow", color: "green", dash: "dashed", arrowheadStart: "dot" });
    ed.quickCreate("shape:aaaaaa01", "right");
    const arrow = ed.store.shapes().find((x) => x.type === "arrow")!;
    expect(arrow.props).toMatchObject({ kind: "elbow", color: "green", dash: "dashed", arrowheadStart: "dot", arrowheadEnd: "arrow" });
  });

  it("skips past shapes already in the way", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01"), geo("shape:aaaaaa02", 180)]);
    const box = ed.quickBox(ed.store.getShape("shape:aaaaaa01")!, "right");
    expect(box.x).toBe(360);
    const up = ed.quickBox(ed.store.getShape("shape:aaaaaa01")!, "top");
    expect(up).toEqual({ x: 0, y: -140, w: 100, h: 60 });
  });

  it("shows dots for a single selected shape and none for text", () => {
    const ed = mk();
    expect(ed.tool).toBe("geo"); // boards open in the Shape tool
    ed.setTool("select");
    ed.store.put([geo("shape:aaaaaa01")]);
    ed.setSelection(["shape:aaaaaa01"]);
    expect(ed.quickTarget()?.id).toBe("shape:aaaaaa01");
    expect(ed.handles().some((h) => (h.id as string) === "rotate")).toBe(false);
    ed.setTool("geo");
    expect(ed.quickTarget()).toBeNull();
  });
});

describe("context toolbar commands", () => {
  it("setProps writes text styling and undefined clears it", () => {
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa1", "a1")]);
    ed.setSelection(["shape:aaaaaa1"]);
    ed.setProps({ bold: true, font: "serif", textColor: "red" }, ["sticky", "text", "geo"]);
    let p = ed.store.getShape("shape:aaaaaa1")!.props as Record<string, unknown>;
    expect(p).toMatchObject({ bold: true, font: "serif", textColor: "red" });
    ed.setProps({ textColor: undefined });
    p = ed.store.getShape("shape:aaaaaa1")!.props as Record<string, unknown>;
    expect("textColor" in p).toBe(false);
  });

  it("convertSelection keeps id, text and style; sticky -> star -> text", () => {
    const ed = mk();
    const s = sticky("shape:aaaaaa2", "a1");
    s.props.text = "hello";
    ed.store.put([{ ...s, props: { ...s.props, bold: true } }]);
    ed.setSelection([s.id]);
    ed.convertSelection("star");
    let r = ed.store.getShape(s.id)!;
    expect(r.type).toBe("geo");
    expect(r.props).toMatchObject({ geo: "star", text: "hello", bold: true });
    ed.convertSelection("text");
    r = ed.store.getShape(s.id)!;
    expect(r.type).toBe("text");
    expect(r.props).toMatchObject({ text: "hello", bold: true });
  });

  it("locked shapes are selectable by click but not moved, and setProps skips them", () => {
    const ed = mk();
    ed.store.put([{ ...sticky("shape:aaaaaa3", "a1"), isLocked: true }]);
    expect(ed.getShapeAt({ x: 100, y: 100 })).toBeNull();
    expect(ed.getShapeAt({ x: 100, y: 100 }, { includeLocked: true })?.id).toBe("shape:aaaaaa3");
    ed.setSelection(["shape:aaaaaa3"]);
    ed.setProps({ bold: true });
    expect((ed.store.getShape("shape:aaaaaa3")!.props as Record<string, unknown>).bold).toBeUndefined();
    ed.setLocked(false);
    expect(ed.store.getShape("shape:aaaaaa3")!.isLocked).toBe(false);
  });
});

describe("icon background", () => {
  it("setProps sets fill and fillColor in one undo step and selectionStyle reflects it", async () => {
    const ed = mk();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';
    const icon: ShapeOf<"icon"> = {
      id: "shape:icon001", type: "icon", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 64, h: 64, svg, name: "box", color: "black" },
    };
    ed.store.put([icon]);
    ed.setSelection([icon.id]);
    ed.setProps({ fill: "solid", fillColor: "blue" }, ["icon"]);
    expect(ed.store.getShape(icon.id)!.props).toMatchObject({ fill: "solid", fillColor: "blue" });
    await Promise.resolve();
    expect(ed.getUi().selectionStyle!.props.fill).toBe("solid");
    ed.undo();
    const p = ed.store.getShape(icon.id)!.props as Record<string, unknown>;
    expect("fill" in p).toBe(false);
    expect("fillColor" in p).toBe(false);
  });
});

describe("insertMedia (emoji / sticker / GIF picker)", () => {
  it("places an emoji at the viewport center, selects it and fans out repeats", () => {
    const ed = mk();
    ed.setTool("geo");
    const a = ed.insertMedia({ kind: "emoji", emoji: "👋🏽" })!;
    expect(a).toMatchObject({ type: "emoji", props: { emoji: "👋🏽", sticker: false } });
    expect([...ed.selection]).toEqual([a.id]);
    expect(ed.tool).toBe("select");
    const b = ed.insertMedia({ kind: "sticker", emoji: "🎉" })!;
    expect(b).toMatchObject({ type: "emoji", props: { sticker: true } });
    expect(b.x === a.x && b.y === a.y).toBe(false);
    expect(ed.store.getShape(b.id)).toBeTruthy();
  });
  it("sizes GIFs by their aspect ratio and stores only the id", () => {
    const ed = mk();
    const g = ed.insertMedia({ kind: "gif", id: "3o7TKSjRrfIPjeiVyM", title: "cat", w: 200, h: 100 })! as ShapeOf<"gif">;
    expect(g.props).toMatchObject({ provider: "giphy", gifId: "3o7TKSjRrfIPjeiVyM", alt: "cat" });
    expect(g.props.h / g.props.w).toBeCloseTo(0.5, 1);
  });
  it("refuses invalid items", () => {
    const ed = mk();
    expect(ed.insertMedia({ kind: "emoji", emoji: "<b>hi</b>" })).toBeNull();
    expect(ed.insertMedia({ kind: "gif", id: "https://evil.example/x", title: "", w: 1, h: 1 })).toBeNull();
    expect(ed.store.shapes()).toHaveLength(0);
  });
});

describe("private mode", () => {
  it("select all, export and CSV leave out other people's hidden shapes", async () => {
    const ed = mk();
    ed.store.put([sticky("shape:mine01", "a1"), { ...sticky("shape:theirs1", "a2", 300), meta: { secret: true } }]);
    ed.setHidden((s) => s.meta.secret === true);
    ed.selectAll();
    expect([...ed.selection]).toEqual(["shape:mine01"]);
    ed.setSelection(["shape:theirs1"]);
    expect(ed.selection.size).toBe(0);
    const { toCsv } = await import("./commands");
    expect(toCsv(ed, null).trim().split("\r\n")).toHaveLength(2);
  });

  it("style changes skip locked shapes in a mixed selection", () => {
    const ed = mk();
    ed.store.put([sticky("shape:open01", "a1"), { ...sticky("shape:lock01", "a2", 300), isLocked: true }]);
    ed.setSelection(["shape:open01", "shape:lock01"]);
    ed.setStyle("color", "blue");
    expect((ed.store.getShape("shape:open01")!.props as { color: string }).color).toBe("blue");
    expect((ed.store.getShape("shape:lock01")!.props as { color: string }).color).toBe("yellow");
  });
});

describe("arrow connection points", () => {
  const geo = (id: string, x = 0, y = 0): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 100, h: 60, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" },
  });
  const anchorOf = (ed: Editor, arrowId: string, terminal: "start" | "end") =>
    ed.bindingsOf(arrowId).find((b) => b.terminal === terminal);

  function drawArrow(ed: Editor) {
    const it = new ArrowCreateInteraction(ed, ptr(90, 30));
    it.move(ptr(200, 30));
    it.move(ptr(310, 45));
    it.up();
    return ed.store.shapes().find((x) => x.type === "arrow")!;
  }

  it("drawing onto shapes binds each end to the nearest side midpoint, fixed", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01"), geo("shape:aaaaaa02", 300)]);
    const arrow = drawArrow(ed);
    expect(anchorOf(ed, arrow.id, "start")).toMatchObject({ toId: "shape:aaaaaa01", normalizedAnchor: { x: 1, y: 0.5 }, isPrecise: true });
    expect(anchorOf(ed, arrow.id, "end")).toMatchObject({ toId: "shape:aaaaaa02", normalizedAnchor: { x: 0, y: 0.5 }, isPrecise: true });
    // Moving the target far below keeps the contact on its left side.
    ed.store.update("shape:aaaaaa02", { y: 500 });
    const [, b] = ed.geom(ed.store.getShape(arrow.id)!).outline as [Vec, Vec];
    expect(b.x).toBeCloseTo(300 - ARROW_GAP);
    expect(b.y).toBeCloseTo(530);
  });

  it("dragging a bound end along its shape slides the contact, in one undo step", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01"), geo("shape:aaaaaa02", 300)]);
    const arrow = drawArrow(ed);
    const before = anchorOf(ed, arrow.id, "end")!;
    const steps = ed.store.undoManager.undoStack.length;
    const it = new ArrowHandleInteraction(ed, arrow.id, "end");
    it.move(ptr(296, 20));
    it.move(ptr(290, 10)); // just outside the edge: stays attached
    it.up();
    const after = anchorOf(ed, arrow.id, "end")!;
    expect(after.id).toBe(before.id);
    expect(after.normalizedAnchor.x).toBe(0);
    expect(after.normalizedAnchor.y).toBeCloseTo(10 / 60);
    expect(ed.store.undoManager.undoStack.length).toBe(steps + 1);
    ed.undo();
    expect(anchorOf(ed, arrow.id, "end")!.normalizedAnchor).toEqual({ x: 0, y: 0.5 });
  });

  it("dropping a bound end on another shape attaches at a midpoint", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01"), geo("shape:aaaaaa02", 300), geo("shape:aaaaaa03", 300, 200)]);
    const arrow = drawArrow(ed);
    const it = new ArrowHandleInteraction(ed, arrow.id, "end");
    it.move(ptr(330, 210));
    it.move(ptr(340, 215));
    it.up();
    expect(anchorOf(ed, arrow.id, "end")).toMatchObject({ toId: "shape:aaaaaa03", normalizedAnchor: { x: 0.5, y: 0 }, isPrecise: true });
  });

  it("a new target's side follows the pointer until release", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01"), geo("shape:aaaaaa02", 300)]);
    const it = new ArrowCreateInteraction(ed, ptr(90, 30));
    it.move(ptr(200, 30));
    it.move(ptr(350, 5)); // enters B near its top
    it.move(ptr(350, 55)); // released near its bottom
    it.up();
    const arrow = ed.store.shapes().find((x) => x.type === "arrow")!;
    expect(anchorOf(ed, arrow.id, "end")!.normalizedAnchor).toEqual({ x: 0.5, y: 1 });
  });

  it("dragging a legacy end converts it to a fixed contact", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01"), geo("shape:aaaaaa02", 300)]);
    const arrow = drawArrow(ed);
    const end = anchorOf(ed, arrow.id, "end")!;
    ed.store.put([{ ...end, normalizedAnchor: { x: 0.5, y: 0.5 }, isPrecise: false }]);
    const it = new ArrowHandleInteraction(ed, arrow.id, "end");
    it.move(ptr(350, -2));
    it.up();
    expect(anchorOf(ed, arrow.id, "end")).toMatchObject({ id: end.id, normalizedAnchor: { x: 0.5, y: 0 }, isPrecise: true });
  });

  it("quick-create joins facing side midpoints", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01")]);
    const id = ed.quickCreate("shape:aaaaaa01", "bottom")!;
    ed.textEditor.stop();
    const arrow = ed.store.shapes().find((x) => x.type === "arrow")!;
    expect(anchorOf(ed, arrow.id, "start")).toMatchObject({ toId: "shape:aaaaaa01", normalizedAnchor: { x: 0.5, y: 1 }, isPrecise: true });
    expect(anchorOf(ed, arrow.id, "end")).toMatchObject({ toId: id, normalizedAnchor: { x: 0.5, y: 0 }, isPrecise: true });
  });
});

describe("font size selection (auto-fit)", () => {
  const sticky = (id: string, props: Record<string, unknown> = {}): ShapeOf<"sticky"> => ({
    id, type: "sticky", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "Hi", ...props },
  }) as ShapeOf<"sticky">;

  it("reports the fitted size, and marks fontSize mixed when only some shapes set it", async () => {
    const ed = mk();
    ed.store.put([sticky("shape:stick01"), sticky("shape:stick02", { fontSize: 30 })]);
    ed.setSelection(["shape:stick01"]);
    await Promise.resolve();
    const one = ed.getUi().selectionStyle!;
    expect(one.autoFontSize).toBeGreaterThan(30);
    expect(one.mixed).not.toContain("fontSize");
    ed.setSelection(["shape:stick01", "shape:stick02"]);
    await Promise.resolve();
    expect(ed.getUi().selectionStyle!.mixed).toContain("fontSize");
    ed.setSelection(["shape:stick02", "shape:stick01"]);
    await Promise.resolve();
    expect(ed.getUi().selectionStyle!.mixed).toContain("fontSize");
  });
});

describe("placement preview", () => {
  const at = { x: 500, y: 300 };
  it("ghosts the active box tool at the cursor, at the size a click places, without touching the store", () => {
    const ed = mk();
    ed.setTool("sticky");
    ed.placeAt = at;
    const s = ed.placePreview()!;
    expect(s.type).toBe("sticky");
    expect(s.opacity).toBeLessThan(1);
    const g = ed.geom(s).box;
    expect(g.x + g.w / 2).toBeCloseTo(at.x);
    expect(g.y + g.h / 2).toBeCloseTo(at.y);
    expect(ed.store.shapes()).toHaveLength(0);

    ed.setTool("geo", "ellipse");
    ed.placeAt = at;
    const geo = ed.placePreview()!;
    expect(geo.type === "geo" && geo.props.geo).toBe("ellipse");

    ed.setTool("text");
    ed.placeAt = at;
    const t = ed.placePreview()!;
    expect(t.type === "text" && t.props.text).toBe("Text");

    ed.setTool("frame");
    ed.placeAt = at;
    expect(ed.placePreview()!.type).toBe("frame");
  });

  it("shows nothing for other tools and clears when leaving box tools", () => {
    const ed = mk();
    ed.setTool("sticky");
    ed.placeAt = at;
    ed.setTool("select");
    expect(ed.placeAt).toBeNull();
    ed.placeAt = at;
    expect(ed.placePreview()).toBeNull();
    ed.setTool("arrow");
    ed.placeAt = at;
    expect(ed.placePreview()).toBeNull();
  });
});

describe("arrows touch the drawn edge in every theme", () => {
  const shape = (id: string, x: number, geo: string): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 120, h: 80, geo, color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" } as ShapeOf<"geo">["props"],
  });
  afterEach(() => setActiveTheme(getTheme("classic")));

  for (const themeId of ["classic", "dark", "glass", "3d", "amorphous"]) {
    for (const geo of ["rectangle", "ellipse", "diamond", "triangle"]) {
      it(`${themeId} / ${geo}`, () => {
        const ed = mk();
        ed.applyTheme(themeId);
        ed.store.put([shape("shape:aaaaaa01", 0, geo), shape("shape:aaaaaa02", 400, geo)]);
        const arrow: ShapeOf<"arrow"> = {
          id: "shape:arrow001", type: "arrow", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
          props: { start: { x: 60, y: 40 }, end: { x: 460, y: 40 }, bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
        };
        ed.store.put([arrow]);
        ed.store.put([
          ed.makeBinding(arrow.id, "start", "shape:aaaaaa01", { x: 1, y: 0.5 }),
          ed.makeBinding(arrow.id, "end", "shape:aaaaaa02", { x: 0, y: 0.5 }),
        ]);
        const [a, b] = ed.geom(ed.store.getShape(arrow.id)!).outline as [Vec, Vec];
        for (const [p, id] of [[a, "shape:aaaaaa01"], [b, "shape:aaaaaa02"]] as const) {
          const s = ed.store.getShape(id)!;
          // On the outline the theme actually draws (rounded / wobbly), else the plain geometry.
          const drawn = surfaceOutline(s) ?? ed.geom(s).outline;
          expect(distToPolyline(p, drawn, true)).toBeLessThan(0.01);
        }
      });
    }
  }
});

describe("pack shape placement", () => {
  const icon = { id: "box", name: "Box", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24"/></svg>', w: 24, h: 24, recolor: true };
  it("arming shows a ghost and adds nothing until the board is clicked", () => {
    const ed = mk();
    ed.armIcon(icon, "test-pack");
    expect(ed.tool).toBe("icon");
    ed.placeAt = { x: 100, y: 100 };
    const g = ed.placePreview()!;
    expect(g.type).toBe("icon");
    expect(g.opacity).toBeLessThan(1);
    expect(g.x + (g.type === "icon" ? g.props.w : 0) / 2).toBeCloseTo(100, 0);
    expect(ed.store.shapes()).toHaveLength(0);

    const s = ed.insertIcon(icon, "test-pack", { x: 100, y: 100 })!;
    expect(ed.store.getShape(s.id)?.type).toBe("icon");
    expect(ed.tool).toBe("select");
    expect(ed.pendingIcon).toBeNull();
    expect(ed.placePreview()).toBeNull();
  });

  it("switching tools drops the armed shape", () => {
    const ed = mk();
    ed.armIcon(icon);
    ed.setTool("select");
    expect(ed.pendingIcon).toBeNull();
  });
});

describe("theme hover", () => {
  afterEach(() => setActiveTheme(getTheme("classic")));
  const geoShape = (id: string, geo: string, x = 0): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 120, h: 80, geo, color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" } as ShapeOf<"geo">["props"],
  });
  const target = (ed: Editor) => (ed as unknown as { hoverTarget(): { id: string } | null }).hoverTarget()?.id ?? null;

  it("hover target skips selected, editing, hidden, faded and interacting shapes", () => {
    const ed = mk();
    const id = "shape:aaaaaa01";
    ed.store.put([sticky(id, "a0")]);
    ed.hoverId = id;
    expect(target(ed)).toBeNull(); // boards open on a placing tool: no hover
    ed.setTool("select");
    ed.hoverId = id;
    expect(target(ed)).toBe(id);
    ed.setTool("sticky");
    expect(target(ed)).toBeNull(); // a stale hover id never draws on another tool
    ed.setTool("select");
    ed.hoverId = id;
    ed.setSelection([id]);
    expect(target(ed)).toBeNull();
    ed.setSelection([]);
    ed.faded.add(id);
    expect(target(ed)).toBeNull();
    ed.faded.clear();
    ed.setHidden(() => true);
    expect(target(ed)).toBeNull();
    ed.setHidden(null);
    ed.hoverId = id;
    ed.interaction = new TranslateInteraction(ed, ptr(10, 10));
    expect(target(ed)).toBeNull();
    ed.interaction = null;
    ed.textEditor.start(id, false);
    expect(target(ed)).toBeNull();
    ed.textEditor.stop();
    ed.hoverId = id;
    expect(target(ed)).toBe(id);
  });

  it("hover follows the themed outline", () => {
    const ed = mk();
    ed.applyTheme("amorphous");
    ed.setTool("select");
    const id = "shape:aaaaaa01";
    ed.store.put([geoShape(id, "ellipse")]);
    ed.hoverId = id;
    const draw = vi.mocked(hover.drawHover);
    draw.mockClear();
    (ed as unknown as { renderOverlay(): void }).renderOverlay();
    expect(draw).toHaveBeenCalledTimes(1);
    const [, pts, closed, paint] = draw.mock.calls[0]!;
    const s = ed.store.getShape(id)!;
    const want = ed.contactGeom(s).outline.map((p) => ed.pageToScreen(p));
    expect(closed).toBe(true);
    expect(pts).toEqual(want);
    expect(pts.length).toBeGreaterThan(4);
    expect(paint.shadow).toEqual(getTheme("amorphous").hover!.shadow);
  });

  it("no hover drawn while the shape is selected", () => {
    const ed = mk();
    const id = "shape:aaaaaa01";
    ed.store.put([sticky(id, "a0")]);
    ed.hoverId = id;
    ed.setSelection([id]);
    const draw = vi.mocked(hover.drawHover);
    draw.mockClear();
    (ed as unknown as { renderOverlay(): void }).renderOverlay();
    expect(draw).not.toHaveBeenCalled();
  });

  it("hover never reaches exports", () => {
    const ed = mk();
    ed.applyTheme("glass");
    ed.store.put([sticky("shape:aaaaaa01", "a0")]);
    ed.hoverId = null;
    const plain = exportSvg(ed);
    ed.hoverId = "shape:aaaaaa01";
    expect(exportSvg(ed)).toBe(plain);
    expect(plain).toBeTruthy();
  });
});

describe("theme default node", () => {
  afterEach(() => setActiveTheme(getTheme("classic")));
  const dbl = (ed: Editor, x = 500, y = 500) => (ed as unknown as { onDoubleClick(p: PointerInfo): void }).onDoubleClick(ptr(x, y));
  const created = (ed: Editor) => ed.store.getShape([...ed.selection][0]!)!;

  it("classic: board opens on the Shape tool with rectangle; double-click empty canvas creates a sticky", () => {
    const ed = mk();
    expect(ed.tool).toBe("geo");
    expect(ed.styles.geo).toBe("rectangle");
    expect(ed.defaultNode()).toEqual({ type: "sticky" });
    dbl(ed);
    expect(created(ed).type).toBe("sticky");
  });

  it("amorphous: pristine board switches to the Sticky tool; double-click creates a sticky", async () => {
    const ed = mk();
    ed.store.setThemeId("amorphous");
    expect(ed.tool).toBe("sticky");
    await Promise.resolve(); // UI state is published in a microtask
    expect(ed.getUi().tool).toBe("sticky");
    dbl(ed);
    expect(created(ed).type).toBe("sticky");
  });

  it("3d: pristine tool stays Shape with kind rounded; double-click creates a rounded geo with strokeWidth 0 and starts editing it", () => {
    const ed = mk();
    ed.store.setThemeId("3d");
    expect(ed.tool).toBe("geo");
    expect(ed.styles.geo).toBe("rounded");
    dbl(ed);
    const s = created(ed) as ShapeOf<"geo">;
    expect(s.type).toBe("geo");
    expect(s.props.geo).toBe("rounded");
    expect(s.props.strokeWidth).toBe(0);
    expect(ed.textEditor.editingId).toBe(s.id);
  });

  it("after the user picks a tool, a theme change does not change the tool", () => {
    const ed = mk();
    ed.setTool("select");
    ed.applyTheme("amorphous");
    expect(ed.tool).toBe("select");
    ed.setTool("geo");
    ed.applyTheme("classic");
    ed.applyTheme("amorphous");
    expect(ed.tool).toBe("geo");
  });

  it("theme change resets the picked kind, but not while the Shape tool is armed", () => {
    const ed = mk();
    ed.setTool("geo", "diamond");
    ed.applyTheme("3d");
    expect(ed.styles.geo).toBe("diamond");
    ed.setTool("select");
    ed.applyTheme("classic");
    expect(ed.styles.geo).toBe("rectangle");
  });

  it("remote theme change (store meta write) behaves like a local one", () => {
    const ed = mk();
    ed.store.setThemeId("3d");
    expect(ed.styles.geo).toBe("rounded");
    expect(ed.defaultNode()).toEqual({ type: "geo", geo: "rounded" });
  });

  it("renaming the board keeps the picked kind", () => {
    const ed = mk();
    ed.setTool("geo", "star");
    ed.setTool("select");
    ed.store.setName("Renamed");
    expect(ed.styles.geo).toBe("star");
  });

  it("unknown theme kind falls back to rectangle", () => {
    const ed = mk();
    const t = getTheme("3d");
    const bad = { ...t, defaults: { ...t.defaults, geo: { ...t.defaults.geo, geo: "nope" } } };
    (ed as unknown as { useThemeDefaults(t: unknown): void }).useThemeDefaults(bad);
    expect(ed.styles.geo).toBe("rectangle");
    expect(ed.defaultNode()).toEqual({ type: "geo", geo: "rectangle" });
  });

  it("quickCreate still copies the source type on a sticky-node theme", () => {
    const ed = mk();
    ed.applyTheme("amorphous");
    ed.store.put([{ ...sticky("shape:aaaaaa01", "a0"), type: "geo", props: { w: 120, h: 80, geo: "ellipse", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" } } as unknown as ShapeOf<"geo">]);
    const id = ed.quickCreate("shape:aaaaaa01", "right")!;
    expect(ed.store.getShape(id)!.type).toBe("geo");
  });

  it("createGeo applies the theme stroke width", () => {
    const ed = mk();
    ed.applyTheme("glass");
    const s = ed.createGeo("rectangle", { x: 0, y: 0 });
    expect(s.props.strokeWidth).toBe(2);
  });
});

describe("nested frames (swimlanes)", () => {
  const frame = (id: string, index: string, x: number, y: number, w: number, h: number, parentId = "page:main"): ShapeOf<"frame"> => ({
    id, type: "frame", parentId, index, x, y, rotation: 0, opacity: 1, isLocked: false, meta: {}, props: { w, h, name: id },
  });
  const POOL = "shape:pool0001", LANE_A = "shape:lanea001", LANE_B = "shape:laneb001", NOTE = "shape:note0001";
  // MCP-style per-parent indexes: the lanes' "a0"/"a1" sort below the pool's "a2" by index alone.
  function pool() {
    const ed = mk();
    const n = { ...sticky(NOTE, "a0", 40), y: 60, parentId: LANE_A, props: { ...sticky(NOTE, "a0").props, w: 100, h: 100 } };
    ed.store.put([
      frame(POOL, "a2", 0, 0, 1000, 600),
      frame(LANE_A, "a0", 20, 40, 960, 240, POOL),
      frame(LANE_B, "a1", 20, 320, 960, 240, POOL),
      n,
    ]);
    return ed;
  }

  it("withDescendants includes grandchildren of nested frames", () => {
    const ed = pool();
    expect([...ed.withDescendants([POOL])].sort()).toEqual([LANE_A, LANE_B, NOTE, POOL].sort());
  });

  it("dragging a pool frame moves lane frames and the shapes inside them", () => {
    const ed = pool();
    ed.setSelection([POOL]);
    const it = new TranslateInteraction(ed, ptr(500, 10));
    ed.interaction = it;
    it.move(ptr(600, 60));
    it.up();
    ed.interaction = null;
    expect(ed.store.getShape(LANE_A)).toMatchObject({ x: 120, y: 90, parentId: POOL });
    expect(ed.store.getShape(NOTE)).toMatchObject({ x: 140, y: 110, parentId: LANE_A });
  });

  it("duplicating a pool copies lanes and their contents with remapped parents", () => {
    const ed = pool();
    ed.setSelection([POOL]);
    ed.duplicate();
    const shapes = ed.store.shapes();
    expect(shapes).toHaveLength(8);
    const [copy] = [...ed.selection];
    expect(copy).not.toBe(POOL);
    const lanes = shapes.filter((s) => s.parentId === copy);
    expect(lanes).toHaveLength(2);
    const notes = shapes.filter((s) => s.type === "sticky" && s.id !== NOTE);
    expect(notes).toHaveLength(1);
    expect(lanes.map((l) => l.id)).toContain(notes[0]!.parentId);
  });

  it("a child frame sorts above its parent even with a lower index", () => {
    const ed = pool();
    const z = ed.zOrder();
    expect(z.indexOf(LANE_A)).toBeGreaterThan(z.indexOf(POOL));
    expect(z.indexOf(LANE_B)).toBeGreaterThan(z.indexOf(POOL));
    expect(z.indexOf(NOTE)).toBeGreaterThan(z.indexOf(LANE_B));
  });

  it("frameAt returns the lane, not the pool", () => {
    const ed = pool();
    expect(ed.frameAt({ x: 500, y: 400 }, new Set())?.id).toBe(LANE_B);
    expect(ed.frameAt({ x: 500, y: 20 }, new Set())?.id).toBe(POOL);
  });

  it("re-sorts when a frame's parent changes", () => {
    const ed = pool();
    ed.zOrder();
    ed.store.update(LANE_A, { parentId: "page:main" });
    const z = ed.zOrder();
    expect(z.indexOf(LANE_A)).toBeLessThan(z.indexOf(POOL));
  });

  it("deleting a pool deletes nested lane frames; non-frame contents return to the page", () => {
    const ed = pool();
    ed.deleteShapes([POOL]);
    expect(ed.store.getShape(POOL)).toBeUndefined();
    expect(ed.store.getShape(LANE_A)).toBeUndefined();
    expect(ed.store.getShape(LANE_B)).toBeUndefined();
    expect(ed.store.getShape(NOTE)).toMatchObject({ parentId: "page:main" });
  });

  it("a lane dragged out of its pool is reparented to the page", () => {
    const ed = pool();
    ed.setSelection([LANE_B]);
    const it = new TranslateInteraction(ed, ptr(500, 400));
    ed.interaction = it;
    it.move(ptr(500, 1400));
    it.up();
    ed.interaction = null;
    expect(ed.store.getShape(LANE_B)?.parentId).toBe("page:main");
    // A lane moved within its pool keeps its parent.
    ed.setSelection([LANE_A]);
    const it2 = new TranslateInteraction(ed, ptr(500, 100));
    ed.interaction = it2;
    it2.move(ptr(510, 110));
    it2.up();
    ed.interaction = null;
    expect(ed.store.getShape(LANE_A)?.parentId).toBe(POOL);
  });

  it("align moving a lane out of its pool reparents it to the page; aligning lanes inside keeps the pool", () => {
    const ed = pool();
    ed.setSelection([LANE_A, LANE_B]);
    align(ed, "left");
    expect(ed.store.getShape(LANE_A)?.parentId).toBe(POOL);
    expect(ed.store.getShape(LANE_B)?.parentId).toBe(POOL);
    const FAR = "shape:far00001";
    ed.store.put([frame(FAR, "a3", 0, 2000, 300, 300)]);
    ed.setSelection([LANE_B, FAR]);
    align(ed, "bottom");
    expect(ed.store.getShape(LANE_B)?.parentId).toBe("page:main");
    expect(ed.store.getShape(FAR)?.parentId).toBe("page:main");
    // The note in the other lane is untouched.
    expect(ed.store.getShape(NOTE)?.parentId).toBe(LANE_A);
  });

  it("withDescendants terminates on a parent cycle", () => {
    const ed = mk();
    const A = "shape:cyclea01", B = "shape:cycleb01";
    ed.store.put([frame(A, "a0", 0, 0, 100, 100, B), frame(B, "a1", 0, 0, 100, 100, A)]);
    expect([...ed.withDescendants([A])].sort()).toEqual([A, B]);
    expect(ed.zOrder()).toHaveLength(2);
  });
});
