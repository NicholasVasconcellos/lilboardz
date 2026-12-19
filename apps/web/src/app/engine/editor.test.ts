import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parseEmbedUrl, parseRecord, registerKind, ROOT_MAP, type ShapeOf } from "@open-board/schema";
import * as Y from "yjs";
import { canRotate, keepsAspect } from "./shapes";
import { testKind } from "@open-board/schema/engage/testkind";
import { insertActivity, insertJoinCard } from "../../engage/insert";
import { BoardStore } from "../store";
import { Editor, INDEX_SOFT_MAX, type PointerInfo } from "./editor";
import { getTheme } from "@open-board/schema";
import { ARROW_GAP, midpointAnchorNear, sidePoint, snapPoints } from "./arrows";
import { dist, distToPolyline } from "./geom";
import { surfaceOutline } from "./render";
import { ACTIVE_THEME, setActiveTheme } from "./theme";
import type { Vec } from "./camera";
import * as hover from "./hover";
import { exportSvg as exportSvgWithFonts, exportSvgMarkup as exportSvg } from "./export";
import { ArrowCreateInteraction, ArrowHandleInteraction, CreateBoxInteraction, ElbowSegmentInteraction, TranslateInteraction } from "./tools";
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
    Object.assign(ed.typeStyles.arrow, { kind: "elbow", color: "green", dash: "dashed", arrowheadStart: "dot" });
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
    it.move(ptr(290, 17)); // just outside the edge: stays attached
    it.up();
    const after = anchorOf(ed, arrow.id, "end")!;
    expect(after.id).toBe(before.id);
    expect(after.normalizedAnchor.x).toBe(0);
    expect(after.normalizedAnchor.y).toBeCloseTo(17 / 60);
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

describe("engage cards", () => {
  const offs: Array<() => void> = [];
  beforeAll(() => offs.push(registerKind(testKind)));
  afterAll(() => offs.forEach((f) => f()));
  const snap = { session: "sess1", rev: 0, state: "open" as const, hidden: false, respondents: 2, data: { counts: [1, 1, 0] } };

  it("insertActivity creates a valid card with the kind's defaults inside the frame under the view center", () => {
    const ed = mk();
    const c = ed.viewCenter();
    ed.store.put([{
      id: "shape:frame001", type: "frame", parentId: "page:main", index: "a0", x: c.x - 1000, y: c.y - 1000, rotation: 0, opacity: 1,
      isLocked: false, meta: {}, props: { w: 2000, h: 2000, name: "Slide" },
    }]);
    const id = insertActivity(ed, "test")!;
    const s = ed.store.getShape(id)!;
    expect(s.type).toBe("activity");
    expect(parseRecord(s)).not.toBeNull();
    expect(s.parentId).toBe("shape:frame001");
    expect(s.props).toMatchObject({ w: 480, h: 360, def: testKind.defaults() });
    expect(s.x + 240).toBeCloseTo(c.x, 0);
    expect([...ed.selection]).toEqual([id]);
    expect(insertActivity(ed, "nosuchkind")).toBeNull();
  });

  it("insertJoinCard creates a 360 x 420 join card", () => {
    const ed = mk();
    const id = insertJoinCard(ed)!;
    expect(ed.store.getShape(id)).toMatchObject({ type: "joincard", props: { w: 360, h: 420, hideQr: false } });
  });

  it("duplicate and paste drop results", () => {
    const ed = mk();
    const id = insertActivity(ed, "test")!;
    expect(ed.store.setResults(id, snap)).toBe(true);
    expect((ed.store.getShape(id) as { results?: unknown }).results).toEqual(snap);
    ed.setSelection([id]);
    ed.duplicate();
    const [copy] = ed.selectedShapes();
    expect(copy!.id).not.toBe(id);
    expect("results" in copy!).toBe(false);
    ed.pasteRecords(ed.collectRecords([id]));
    expect(ed.selectedShapes().every((s) => !("results" in s))).toBe(true);
    // The original keeps its results.
    expect((ed.store.getShape(id) as { results?: unknown }).results).toEqual(snap);
  });

  it("double click: editor request on a draft, toast on a live card", async () => {
    const ed = mk();
    const id = insertActivity(ed, "test")!;
    const s = ed.store.getShape(id)!;
    const asked: string[] = [];
    ed.subscribeActivityEdit((x) => asked.push(x));
    expect(ed.editActivity(id)).toBe(true);
    expect(asked).toEqual([id]);
    ed.store.setResults(id, snap);
    ed.setEngageCard({ liveSessionId: "sess1", joinUrl: null, participants: null });
    expect(ed.editActivity(id)).toBe(false);
    await Promise.resolve();
    expect(ed.getUi().toast).toBe("Stop the activity to edit it.");
    // From another (ended) session the card is closed: editable.
    ed.setEngageCard({ liveSessionId: null, joinUrl: null, participants: null });
    expect(ed.editActivity(s.id)).toBe(true);
  });
});

describe("arrows touch the drawn edge in every theme", () => {
  const shape = (id: string, x: number, geo: string): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 120, h: 80, geo, color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" } as ShapeOf<"geo">["props"],
  });
  afterEach(() => setActiveTheme(getTheme("classic")));

  for (const themeId of ["classic", "dark", "glass", "3d", "amorphous", "paper"]) {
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

describe("read-only and suspended editors", () => {
  const key = (k: string, over: KeyboardEventInit = {}) =>
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...over }));

  function mkReadOnly() {
    const store = new BoardStore("preview", { persist: false });
    const el = document.createElement("div");
    document.body.appendChild(el);
    const ed = new Editor(store, el, { readOnly: true });
    editors.push(ed);
    return ed;
  }

  it("read-only: hand tool only, ignores keys, never writes", () => {
    const ed = mkReadOnly();
    ed.store.put([sticky("shape:aaaaaa01", "a0")]);
    const stack = ed.store.undoManager.undoStack.length;
    const updates: number[] = [];
    ed.store.doc.on("update", () => updates.push(1));
    expect(ed.tool).toBe("hand");
    ed.setTool("sticky");
    expect(ed.tool).toBe("hand");
    expect(ed.overlayCanvas.getAttribute("aria-label")).toBe("Version preview (read-only)");
    ed.setSelection(["shape:aaaaaa01"]);
    key("Delete");
    key("n");
    key("z", { ctrlKey: true });
    key("d", { ctrlKey: true });
    expect(ed.store.has("shape:aaaaaa01")).toBe(true);
    expect(ed.tool).toBe("hand");
    expect(updates).toHaveLength(0);
    expect(ed.store.undoManager.undoStack.length).toBe(stack);
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    ed.overlayCanvas.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it("suspended: ignores Delete and Ctrl+Z, works again once resumed", () => {
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01", "a0"), sticky("shape:aaaaaa02", "a1")]);
    ed.setSelection(["shape:aaaaaa01"]);
    ed.setSuspended(true);
    key("Delete");
    key("z", { ctrlKey: true });
    expect(ed.store.has("shape:aaaaaa01")).toBe(true);
    expect(ed.store.has("shape:aaaaaa02")).toBe(true);
    ed.setSuspended(false);
    key("Delete");
    expect(ed.store.has("shape:aaaaaa01")).toBe(false);
  });

  it("resuming restores the live board's theme after a preview changed it", () => {
    const ed = mk();
    ed.store.initThemeId("dark");
    setActiveTheme(getTheme("dark"));
    ed.setSuspended(true);
    const preview = mkReadOnly();
    preview.store.restore({ puts: [], deletes: [], meta: { name: "", icon: "", theme: "classic" }, added: 0, updated: 0, removed: 0 });
    expect(ACTIVE_THEME.id).toBe("classic");
    // The suspended editor ignores theme changes while the preview is up.
    ed.store.setThemeId("dark");
    expect(ACTIVE_THEME.id).toBe("classic");
    preview.destroy();
    ed.setSuspended(false);
    expect(ACTIVE_THEME.id).toBe("dark");
  });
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

describe("dragging elbow segments", () => {
  const box = (id: string, x: number, y: number): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 100, h: 60, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" },
  });
  function setup() {
    const ed = mk();
    ed.store.put([box("shape:aaaaaa01", 0, 0), box("shape:aaaaaa02", 300, -200)]);
    const arrow: ShapeOf<"arrow"> = {
      id: "shape:arrow001", type: "arrow", parentId: "page:main", index: "a1", x: 100, y: 30, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { start: { x: 0, y: 0 }, end: { x: 200, y: -200 }, bend: 0, kind: "elbow", color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
    };
    ed.store.put([arrow]);
    ed.store.put([
      ed.makeBinding(arrow.id, "start", "shape:aaaaaa01", { x: 1, y: 0.5 }),
      ed.makeBinding(arrow.id, "end", "shape:aaaaaa02", { x: 0, y: 0.5 }),
    ]);
    ed.setSelection([arrow.id]);
    return { ed, id: arrow.id };
  }
  const path = (ed: Editor, id: string) => ed.geom(ed.store.getShape(id)!).path!;

  it("shows a handle per segment and grabs a segment from the line", () => {
    const { ed, id } = setup();
    const r = path(ed, id); // right of A -> left of B: Z with a vertical middle at x=200
    expect(r).toHaveLength(4);
    expect(ed.handles().filter((h) => h.id.startsWith("seg:")).map((h) => h.id)).toEqual(["seg:0", "seg:1", "seg:2"]);
    expect(ed.elbowSegmentAt({ x: 202, y: -60 })).toEqual({ arrowId: id, seg: 1 });
  });

  it("moves only the dragged segment; ends stay attached; one undo step", () => {
    const { ed, id } = setup();
    const before = path(ed, id);
    const steps = ed.store.undoManager.undoStack.length;
    const it = new ElbowSegmentInteraction(ed, id, 1);
    it.move(ptr(230, -60));
    it.move(ptr(250, -80));
    it.up();
    const r = path(ed, id);
    expect(r[0]).toEqual(before[0]);
    expect(r[r.length - 1]).toEqual(before[before.length - 1]);
    expect(r[1]).toEqual({ x: 250, y: before[0]!.y });
    expect(r[2]).toEqual({ x: 250, y: before[3]!.y });
    expect(ed.bindingsOf(id)).toHaveLength(2);
    expect(ed.store.undoManager.undoStack.length).toBe(steps + 1);
    // Moving a bound shape keeps the edited segment where it was.
    ed.store.update("shape:aaaaaa01", { y: 40 });
    expect(path(ed, id)[1]!.x).toBe(250);
    ed.undo();
    ed.undo();
    expect(path(ed, id)).toEqual(before);
  });

  it("dragging the first segment adds a jog; moving an end goes back to automatic", () => {
    const { ed, id } = setup();
    const it = new ElbowSegmentInteraction(ed, id, 0);
    it.move(ptr(150, 90));
    it.up();
    const r = path(ed, id);
    expect(r.length).toBe(6);
    expect(r[2]!.y).toBe(90);
    expect(r[1]!.y).toBe(r[0]!.y); // still leaves A to the right
    const h = new ArrowHandleInteraction(ed, id, "end");
    h.move(ptr(305, -175));
    h.up();
    expect((ed.store.getShape(id) as ShapeOf<"arrow">).props.route).toBeUndefined();
  });

  it("flip mirrors an edited route", () => {
    const { ed, id } = setup();
    const it = new ElbowSegmentInteraction(ed, id, 1);
    it.move(ptr(250, -80));
    it.up();
    ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02", id]);
    ed.flipSelection("horizontal");
    const r = path(ed, id);
    // Pivot: center of A ∪ B = x 200; the lane at 250 mirrors to 150.
    expect(r[1]!.x).toBeCloseTo(150);
  });
});

describe("connections snap to the real outline", () => {
  const chevron = (id: string, x: number): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 180, h: 100, geo: "chevron", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" },
  });
  afterEach(() => setActiveTheme(getTheme("classic")));

  for (const themeId of ["classic", "amorphous"]) {
    it(`side anchors land on the chevron's tip and notch, not the box (${themeId})`, () => {
      const ed = mk();
      ed.applyTheme(themeId);
      ed.store.put([chevron("shape:aaaaaa01", 0), chevron("shape:aaaaaa02", 400)]);
      const g = ed.geom(ed.store.getShape("shape:aaaaaa01")!);
      expect(sidePoint(g, "right")).toEqual({ x: 180, y: 50 });
      expect(sidePoint(g, "left")).toEqual({ x: 50, y: 50 }); // the notch
      expect(sidePoint(g, "top")).toEqual({ x: 65, y: 0 }); // top edge's midpoint
      const arrow: ShapeOf<"arrow"> = {
        id: "shape:arrow001", type: "arrow", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
        props: { start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, bend: 0, color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
      };
      ed.store.put([arrow]);
      ed.store.put([
        ed.makeBinding(arrow.id, "start", "shape:aaaaaa01", { x: 1, y: 0.5 }),
        ed.makeBinding(arrow.id, "end", "shape:aaaaaa02", { x: 0, y: 0.5 }),
      ]);
      const [a, b] = ed.geom(ed.store.getShape(arrow.id)!).outline as [Vec, Vec];
      // Within the theme's wobble of the true tip / notch.
      expect(dist(a, { x: 180, y: 50 })).toBeLessThan(6);
      expect(dist(b, { x: 450, y: 50 })).toBeLessThan(6);
    });
  }

  it("new connections snap to vertices and edge midpoints; quick dots sit by the real sides", () => {
    const ed = mk();
    ed.store.put([chevron("shape:aaaaaa01", 0)]);
    const g = ed.geom(ed.store.getShape("shape:aaaaaa01")!);
    const pts = snapPoints(g);
    expect(pts).toHaveLength(12); // 6 vertices + 6 edge midpoints
    for (const p of pts) expect(distToPolyline(p, g.outline, true)).toBeLessThan(1e-9);
    // Pointer near the lower slanted edge of the notch: its midpoint.
    const anchor = midpointAnchorNear(g, { x: 30, y: 72 });
    expect(anchor.x * 180).toBeCloseTo(25);
    expect(anchor.y * 100).toBeCloseTo(75);
    const left = ed.quickDots(ed.store.getShape("shape:aaaaaa01")!).find((d) => d.dir === "left")!;
    expect(left.p.y).toBe(50);
    expect(left.p.x).toBeGreaterThan(0); // in front of the notch, not off the box
  });
});

describe("shapes panel pick", () => {
  it("stays marked while armed, reports the placement, then clears", () => {
    const ed = mk();
    ed.setTool("geo", "ellipse");
    ed.setPanelPick("geo:ellipse");
    expect(ed.panelPick).toBe("geo:ellipse");
    let pickAtPlace: string | null = "none";
    ed.onPlaced(() => { pickAtPlace = ed.panelPick; });
    const it = new CreateBoxInteraction(ed, ptr(100, 100), "geo");
    it.up();
    expect(ed.store.shapes()).toHaveLength(1);
    expect(pickAtPlace).toBe("geo:ellipse");
    expect(ed.tool).toBe("select");
    expect(ed.panelPick).toBeNull();
  });

  it("any tool change drops the pick", () => {
    const ed = mk();
    ed.setTool("geo", "ellipse");
    ed.setPanelPick("geo:ellipse");
    ed.setTool("sticky");
    expect(ed.panelPick).toBeNull();
  });
});

describe("web embeds", () => {
  const YT = "dQw4w9WgXcQ";
  const ytRef = () => parseEmbedUrl(`https://www.youtube.com/watch?v=${YT}`)!;
  const big = () => {
    const ed = mk();
    ed.width = 1200;
    ed.height = 800;
    ed.setCamera({ x: 0, y: 0, z: 1 });
    return ed;
  };
  const paste = (ed: Editor, text: string) =>
    (ed as unknown as { onPaste: (e: unknown) => void }).onPaste({ clipboardData: { getData: (t: string) => (t === "text/plain" ? text : "") }, preventDefault() {} });
  const key = (ed: Editor, k: string) => ed.overlayCanvas.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  const dbl = (ed: Editor, p: Vec) => (ed as unknown as { onDoubleClick: (i: PointerInfo) => void }).onDoubleClick(ptr(p.x, p.y));
  const embeds = (ed: Editor) => ed.store.shapes().filter((s) => s.type === "embed");

  it("insertEmbed makes an embed shape at the viewport center, selected, tool = select", () => {
    const ed = big();
    ed.setTool("draw");
    const s = ed.insertEmbed(ytRef())!;
    expect(s.type).toBe("embed");
    const c = { x: s.x + (s.props as { w: number }).w / 2, y: s.y + (s.props as { h: number }).h / 2 };
    expect(c.x).toBeCloseTo(600);
    expect(c.y).toBeCloseTo(400);
    expect(s.props).toMatchObject({ w: 480, h: 270, title: "YouTube video", source: { provider: "youtube", id: YT } });
    expect(ed.tool).toBe("select");
    expect([...ed.selection]).toEqual([s.id]);
  });

  it("insertEmbed at a point centers it there and keeps the provider ratio", () => {
    const ed = big();
    ed.setCamera({ x: 0, y: 0, z: 2 });
    const s = ed.insertEmbed(parseEmbedUrl(`https://www.youtube.com/shorts/${YT}`)!, { x: 50, y: 60 }) as ShapeOf<"embed">;
    // Tall (9:16 Shorts): the long side gets the 480 screen px, so the card fits the viewport.
    expect(s.props.h).toBe(240);
    expect(s.props.w).toBe(Math.round((240 * 270) / 480));
    expect(s.x + s.props.w / 2).toBeCloseTo(50);
    expect(s.y + s.props.h / 2).toBeCloseTo(60);
  });

  it("pasting a YouTube link makes an embed, not a sticky", () => {
    const ed = big();
    paste(ed, `https://youtu.be/${YT}`);
    expect(embeds(ed)).toHaveLength(1);
    expect(ed.store.shapes().filter((s) => s.type === "sticky")).toHaveLength(0);
    expect(JSON.stringify(embeds(ed)[0]!.props)).not.toContain("youtu.be");
  });

  it("pasting two links still makes stickies", () => {
    const ed = big();
    paste(ed, `https://youtu.be/${YT}\nhttps://example.com/`);
    expect(embeds(ed)).toHaveLength(0);
    expect(ed.store.shapes().filter((s) => s.type === "sticky")).toHaveLength(2);
  });

  it("one undo removes a pasted embed", () => {
    const ed = big();
    paste(ed, "https://example.com/");
    expect(embeds(ed)).toHaveLength(1);
    ed.undo();
    expect(ed.store.shapes()).toHaveLength(0);
  });

  it("double-click and Enter open the embed; Escape closes it", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef())!;
    dbl(ed, { x: s.x + 10, y: s.y + 10 });
    expect(ed.activeEmbedId).toBe(s.id);
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    key(ed, "Escape");
    expect(ed.activeEmbedId).toBeNull();
    expect([...ed.selection]).toEqual([s.id]);
    key(ed, "Enter");
    expect(ed.activeEmbedId).toBe(s.id);
    // Escape on the bar closes too.
    ed.embeds.root.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(ed.activeEmbedId).toBeNull();
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
  });

  it("double-click opens a locked embed", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef())!;
    ed.store.update(s.id, { isLocked: true });
    dbl(ed, { x: s.x + 10, y: s.y + 10 });
    expect(ed.activeEmbedId).toBe(s.id);
  });

  it("double-click never loads a generic web embed; Enter still does", () => {
    const ed = big();
    const s = ed.insertEmbed(parseEmbedUrl("https://example.com/")!)!;
    ed.store.update(s.id, { isLocked: true });
    ed.setSelection([]);
    dbl(ed, { x: s.x + 10, y: s.y + 10 });
    expect(ed.activeEmbedId).toBeNull();
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
    expect([...ed.selection]).toEqual([s.id]);
    expect((ed as unknown as { toastMsg: string | null }).toastMsg).toContain("Enter");
    key(ed, "Enter");
    expect(ed.activeEmbedId).toBe(s.id);
    ed.closeEmbed();
  });

  it("pointer down on the canvas closes the open embed", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef())!;
    ed.activateEmbed(s.id);
    expect(ed.activeEmbedId).toBe(s.id);
    ed.overlayCanvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 5, clientY: 5 }));
    expect(ed.activeEmbedId).toBeNull();
  });

  it("changing the selection closes the open embed", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef())!;
    ed.store.put([sticky("shape:aaaaaa01", "a0", 2000)]);
    ed.activateEmbed(s.id);
    ed.setSelection([s.id]);
    expect(ed.activeEmbedId).toBe(s.id);
    ed.setSelection(["shape:aaaaaa01"]);
    expect(ed.activeEmbedId).toBeNull();
    ed.setSelection([s.id]);
    ed.activateEmbed(s.id);
    ed.setTool("draw");
    expect(ed.activeEmbedId).toBeNull();
  });

  it("a remote source change closes the embed and never reopens it", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef()) as ShapeOf<"embed">;
    ed.activateEmbed(s.id);
    const m = ed.store.doc.getMap(ROOT_MAP).get(s.id) as Y.Map<unknown>;
    ed.store.doc.transact(() => m.set("props", { ...s.props, source: { provider: "youtube", id: "aaaaaaaaaaa" } }), "remote");
    expect(ed.activeEmbedId).toBeNull();
    expect((ed as unknown as { toastMsg: string | null }).toastMsg).toBe("This embed was changed.");
    ed.store.doc.transact(() => m.set("props", s.props), "remote");
    expect(ed.activeEmbedId).toBeNull();
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
  });

  it("embedToNote swaps the card for a sticky with the page URL in one undo step", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef(), { x: 100, y: 100 })!;
    ed.embedToNote(s.id);
    const all = ed.store.shapes();
    expect(all).toHaveLength(1);
    const note = all[0] as ShapeOf<"sticky">;
    expect(note.type).toBe("sticky");
    expect(note.props.text).toBe(`https://www.youtube.com/watch?v=${YT}`);
    expect(note.x + note.props.w / 2).toBeCloseTo(100);
    expect([...ed.selection]).toEqual([note.id]);
    ed.undo();
    expect(ed.store.shapes().map((r) => r.id)).toEqual([s.id]);
  });

  it("openEmbedInTab opens the page URL with noopener", () => {
    const ed = big();
    const s = ed.insertEmbed(ytRef())!;
    const calls: unknown[][] = [];
    const orig = window.open;
    window.open = ((...a: unknown[]) => (calls.push(a), null)) as typeof window.open;
    try {
      ed.openEmbedInTab(s.id);
    } finally {
      window.open = orig;
    }
    expect(calls).toEqual([[`https://www.youtube.com/watch?v=${YT}`, "_blank", "noopener,noreferrer"]]);
  });

  it("video embeds keep their aspect on resize; web embeds do not", () => {
    const ed = big();
    const v = ed.insertEmbed(ytRef())!;
    const w = ed.insertEmbed(parseEmbedUrl("https://example.com/")!)!;
    expect(keepsAspect(v)).toBe(true);
    expect(keepsAspect(w)).toBe(false);
  });

  it("embeds cannot rotate", () => {
    const ed = big();
    const v = ed.insertEmbed(ytRef())!;
    expect(canRotate(v)).toBe(false);
    expect(ed.geom({ ...v, rotation: 1 }).rotation).toBe(0);
    // Rotate commands skip embeds, like frames, so no hidden rotation is stored.
    ed.rotateSelection(90);
    expect(ed.store.getShape(v.id)!.rotation).toBe(0);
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

  it("SVG export inlines the Paper theme's bundled fonts (and none for system-font themes)", async () => {
    const ed = mk();
    ed.store.put([{ ...sticky("shape:aaaaaa01", "a0"), props: { ...sticky("shape:aaaaaa01", "a0").props, text: "hi" } }]);
    const fetchFn = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))) as unknown as typeof fetch;
    ed.applyTheme("classic");
    expect(await exportSvgWithFonts(ed, null, fetchFn)).toBe(exportSvg(ed));
    expect(fetchFn).not.toHaveBeenCalled();
    ed.applyTheme("paper");
    const svg = (await exportSvgWithFonts(ed, null, fetchFn))!;
    expect(svg).toContain(`@font-face{font-family:"Patrick Hand"`);
    expect(svg).toContain("data:font/woff2;base64,AQID");
    expect(fetchFn).toHaveBeenCalled();
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(doc.documentElement.firstElementChild!.tagName).toBe("defs");
    ed.applyTheme("classic");
  });

  it("hover never reaches exports", () => {
    const ed = mk();
    ed.applyTheme("glass");
    ed.setTool("select");
    ed.store.put([sticky("shape:aaaaaa01", "a0")]);
    ed.hoverId = null;
    const plain = exportSvg(ed);
    ed.hoverId = "shape:aaaaaa01";
    // The hover is live on the canvas (so the export check below is meaningful)...
    const draw = vi.mocked(hover.drawHover);
    draw.mockClear();
    (ed as unknown as { renderOverlay(): void }).renderOverlay();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw.mock.calls[0]![3].glow).toEqual(getTheme("glass").hover!.glow);
    // ...but the export neither paints it nor changes.
    draw.mockClear();
    const hovered = exportSvg(ed);
    expect(draw).not.toHaveBeenCalled();
    expect(hovered).toBe(plain);
    expect(plain).toContain("<svg");
  });

  it("hover fade restarts only when the pointer moves to another shape, not after a select or drag hid it", () => {
    const ed = mk();
    ed.applyTheme("glass"); // fadeMs 120
    ed.setTool("select");
    const a = "shape:aaaaaa01";
    const b = "shape:aaaaaa02";
    ed.store.put([sticky(a, "a0"), sticky(b, "a1", 400)]);
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const draw = vi.mocked(hover.drawHover);
    const alphaAt = (t: number) => {
      now = t;
      draw.mockClear();
      (ed as unknown as { renderOverlay(): void }).renderOverlay();
      return draw.mock.calls.length ? draw.mock.calls[0]![4].alpha : null;
    };
    try {
      ed.hoverId = a;
      expect(alphaAt(1000)).toBe(0);
      expect(alphaAt(1060)).toBeCloseTo(0.5);
      ed.setSelection([a]);
      expect(alphaAt(2000)).toBeNull();
      ed.setSelection([]);
      expect(alphaAt(2001)).toBe(1); // same shape: no new fade
      ed.interaction = new TranslateInteraction(ed, ptr(10, 10));
      expect(alphaAt(3000)).toBeNull();
      ed.interaction = null;
      expect(alphaAt(3001)).toBe(1);
      ed.hoverId = b;
      expect(alphaAt(4000)).toBe(0); // another shape fades in
      ed.hoverId = null;
      expect(alphaAt(5000)).toBeNull();
      ed.hoverId = b;
      expect(alphaAt(5000)).toBe(0); // left and came back: fades again
    } finally {
      clock.mockRestore();
    }
  });

  it("frames that only step the hover fade skip frame listeners", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const run = () => {
      const cb = frames.shift();
      cb?.(now);
      return !!cb;
    };
    try {
      const ed = mk();
      ed.applyTheme("dark"); // fadeMs 120
      ed.setTool("select");
      ed.store.put([sticky("shape:aaaaaa01", "a0")]);
      while (run()); // settle startup frames
      const seen = vi.fn();
      ed.subscribeFrame(seen);
      ed.hoverId = "shape:aaaaaa01";
      ed.requestRender(false);
      expect(run()).toBe(true); // first hover frame: a real request
      expect(seen).toHaveBeenCalledTimes(1);
      now += 30;
      expect(run()).toBe(true); // fade step
      now += 30;
      expect(run()).toBe(true); // fade step
      expect(seen).toHaveBeenCalledTimes(1);
      ed.requestRender(false); // any other request still reaches listeners
      expect(run()).toBe(true);
      expect(seen).toHaveBeenCalledTimes(2);
      now += 200;
      while (run());
      expect(seen).toHaveBeenCalledTimes(2);
    } finally {
      raf.mockRestore();
      clock.mockRestore();
    }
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

  it("frameAt skips frames hidden by private mode", () => {
    const ed = pool();
    ed.setHidden((s) => s.id === LANE_B);
    expect(ed.frameAt({ x: 500, y: 400 }, new Set())?.id).toBe(POOL);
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

describe("fast build", () => {
  const geo = (id: string, x = 0, y = 0, extra: Partial<ShapeOf<"geo">> = {}): ShapeOf<"geo"> => ({
    id, type: "geo", parentId: "page:main", index: "a0", x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 100, h: 60, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "hi" },
    ...extra,
  });
  const A = "shape:aaaaaa01";
  const KEYS = { right: "ArrowRight", left: "ArrowLeft", top: "ArrowUp", bottom: "ArrowDown" } as const;
  /** Key on the canvas (board scope, through the window listener). */
  const canvasKey = (ed: Editor, key: string, o: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true, ...o });
    ed.overlayCanvas.dispatchEvent(e);
    return e;
  };
  /** Key in the label textarea (text scope). */
  const editKey = (ed: Editor, key: string, o: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true, ...o });
    ed.textEditor.el.dispatchEvent(e);
    return e;
  };
  const alt = (ed: Editor, dir: keyof typeof KEYS, shift = false, where: "canvas" | "edit" = "edit") =>
    (where === "canvas" ? canvasKey : editKey)(ed, KEYS[dir], { altKey: true, shiftKey: shift });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const arrows = (ed: Editor) => ed.store.shapes().filter((s) => s.type === "arrow");
  const nonArrows = (ed: Editor) => ed.store.shapes().filter((s) => s.type !== "arrow");
  const ends = (ed: Editor) =>
    arrows(ed).map((a) => {
      const b = ed.bindingsOf(a.id);
      return [b.find((x) => x.terminal === "start")!.toId, b.find((x) => x.terminal === "end")!.toId];
    });
  const ready = (ed: Editor, ...shapes: ShapeOf<"geo">[]) => {
    ed.setTool("select");
    ed.store.put(shapes.length ? shapes : [geo(A)]);
    ed.setSelection([shapes[0]?.id ?? A]);
  };
  const type = (ed: Editor, text: string) => {
    ed.textEditor.el.value = text;
    ed.textEditor.el.dispatchEvent(new Event("input"));
  };

  it("Alt+ArrowRight on a selected shape adds a connected shape and opens text edit", async () => {
    const ed = mk();
    ready(ed);
    const e = alt(ed, "right", false, "canvas");
    expect(e.defaultPrevented).toBe(true);
    const id = ed.textEditor.editingId!;
    expect(id).not.toBe(A);
    expect(ed.store.getShape(id)).toMatchObject({ x: 180, y: 0 });
    const a = arrows(ed)[0]!;
    const bs = ed.bindingsOf(a.id);
    expect(bs.find((b) => b.terminal === "start")).toMatchObject({ toId: A, normalizedAnchor: { x: 1, y: 0.5 } });
    expect(bs.find((b) => b.terminal === "end")).toMatchObject({ toId: id, normalizedAnchor: { x: 0, y: 0.5 } });
    await tick();
    expect(ed.getUi().build).toBe("chain");
  });

  it("board full mid-write leaves no half-made shape or arrow and keeps the selection", () => {
    const ed = mk();
    ready(ed);
    // Room for the shape and the arrow, not the bindings.
    const store = ed.store as unknown as { fits: (r: { id: string }) => boolean };
    const fits = vi.spyOn(store, "fits").mockImplementation((r) => !r.id.startsWith("binding:"));
    const before = ed.store.shapes().length;
    const steps = ed.store.undoManager.undoStack.length;
    const e = alt(ed, "right", false, "canvas");
    fits.mockRestore();
    expect(e.defaultPrevented).toBe(true);
    expect(ed.store.shapes().length).toBe(before);
    expect(ed.store.bindings()).toHaveLength(0);
    expect(ed.store.undoManager.undoStack.length).toBe(steps);
    expect(ed.store.undoManager.redoStack.length).toBe(0);
    expect(ed.textEditor.editingId).toBeNull();
    expect([...ed.selection]).toEqual([A]);
    expect(ed.build).toBeNull();
  });

  it("board full while connecting to a neighbour leaves no half-made arrow and still moves into it", () => {
    const ed = mk();
    const B = "shape:aaaaaa02";
    ready(ed, geo(A), geo(B, 200, 0));
    const store = ed.store as unknown as { fits: (r: { id: string }) => boolean };
    const fits = vi.spyOn(store, "fits").mockImplementation((r) => !r.id.startsWith("binding:"));
    const steps = ed.store.undoManager.undoStack.length;
    alt(ed, "right", false, "canvas");
    fits.mockRestore();
    expect(arrows(ed)).toHaveLength(0);
    expect(ed.store.bindings()).toHaveLength(0);
    expect(ed.store.undoManager.undoStack.length).toBe(steps);
    expect(ed.store.undoManager.redoStack.length).toBe(0);
    expect(ed.textEditor.editingId).toBe(B);
    expect(ed.build).toMatchObject({ current: B, step: null });
  });

  it("Tab during an IME composition does not add a shape", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    ed.textEditor.el.dispatchEvent(new CompositionEvent("compositionstart"));
    editKey(ed, "Tab");
    alt(ed, "right");
    expect(ed.textEditor.editingId).toBe(b);
    expect(arrows(ed)).toHaveLength(1);
    ed.textEditor.el.dispatchEvent(new CompositionEvent("compositionend"));
  });

  it("Esc during an IME composition does not stop editing", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    ed.textEditor.el.dispatchEvent(new CompositionEvent("compositionstart"));
    editKey(ed, "Escape");
    expect(ed.textEditor.editingId).toBe(b);
    ed.textEditor.el.dispatchEvent(new CompositionEvent("compositionend"));
    // Some browsers send the closing keydown with isComposing after compositionend.
    editKey(ed, "Escape", { isComposing: true });
    expect(ed.textEditor.editingId).toBe(b);
    editKey(ed, "Escape");
    expect(ed.textEditor.editingId).toBeNull();
  });

  it("repeated Alt+Arrow in the textarea chains A→B→C", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    alt(ed, "right");
    const c = ed.textEditor.editingId!;
    expect(ed.store.getShape(c)!.x).toBe(360);
    expect(ends(ed)).toEqual([[A, b], [b, c]]);
  });

  it("Alt+Shift+ArrowDown then Alt+ArrowRight twice fans three arrows out of the fork shape without overlap", async () => {
    const ed = mk();
    ready(ed);
    alt(ed, "bottom", true, "canvas");
    alt(ed, "right");
    alt(ed, "right");
    expect(ends(ed).map(([from]) => from)).toEqual([A, A, A]);
    const kids = nonArrows(ed).filter((s) => s.id !== A).map((s) => ed.geom(s).bounds);
    expect(kids).toHaveLength(3);
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const p = kids[i]!, q = kids[j]!;
      expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h).toBe(false);
    }
    await tick();
    expect(ed.getUi().build).toBe("fork");
  });

  it("Tab repeats the last direction and Shift+Tab goes the opposite way during a session", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "bottom", false, "canvas");
    const b = ed.textEditor.editingId!;
    const t = editKey(ed, "Tab");
    expect(t.defaultPrevented).toBe(true);
    const c = ed.textEditor.editingId!;
    expect(ed.store.getShape(c)).toMatchObject({ x: 0, y: 280 });
    // Shift+Tab goes back up: B is in the slot, so it moves into B (no new shape).
    editKey(ed, "Tab", { shiftKey: true });
    expect(ed.textEditor.editingId).toBe(b);
    expect(nonArrows(ed)).toHaveLength(3);
  });

  it("Tab falls through and ends the session when the anchor can no longer build", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "bottom", true, "canvas"); // fork at A
    const b = ed.textEditor.editingId!;
    ed.store.put([{ ...ed.store.getShape(A)!, isLocked: true }]); // locked by a peer mid-session
    const t = editKey(ed, "Tab");
    expect(t.defaultPrevented).toBe(false);
    expect(ed.build).toBeNull();
    expect(nonArrows(ed)).toHaveLength(2);
    expect(ed.textEditor.editingId).toBe(b);
  });

  it("Tab on a sticky outside a session still adds a plain note with no arrow", () => {
    const ed = mk();
    ed.setTool("select");
    ed.store.put([sticky("shape:sticky01", "a0")]);
    ed.textEditor.start("shape:sticky01");
    editKey(ed, "Tab");
    expect(ed.store.shapes().filter((s) => s.type === "sticky")).toHaveLength(2);
    expect(arrows(ed)).toHaveLength(0);
    expect(ed.build).toBeNull();
  });

  it("Option+Arrow in the textarea outside a session is left alone", () => {
    const ed = mk();
    ready(ed);
    ed.textEditor.start(A);
    const e = alt(ed, "right");
    expect(e.defaultPrevented).toBe(false);
    expect(ed.store.shapes()).toHaveLength(1);
  });

  it("Esc on an empty new shape removes shape, arrow and bindings, adds no undo entry and selects the previous shape", () => {
    const ed = mk();
    ready(ed);
    const before = ed.store.undoManager.undoStack.length;
    alt(ed, "right", false, "canvas");
    editKey(ed, "Escape");
    expect(ed.store.shapes().map((s) => s.id)).toEqual([A]);
    expect(ed.store.bindings()).toHaveLength(0);
    expect(ed.store.undoManager.undoStack.length).toBe(before);
    expect([...ed.selection]).toEqual([A]);
    expect(ed.build).toBeNull();
    expect(ed.textEditor.editingId).toBeNull();
  });

  it("Esc on the second empty new shape rolls back only that one; the first keeps its text and undo step", () => {
    const ed = mk();
    ready(ed);
    const before = ed.store.undoManager.undoStack.length;
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    type(ed, "x");
    alt(ed, "right");
    type(ed, "y");
    type(ed, "");
    editKey(ed, "Escape");
    expect(nonArrows(ed).map((s) => s.id).sort()).toEqual([A, b].sort());
    expect(ends(ed)).toEqual([[A, b]]);
    expect(ed.store.getShape(b)?.props).toMatchObject({ text: "x" });
    expect(ed.store.undoManager.undoStack.length).toBe(before + 1);
    expect(ed.store.undoManager.redoStack.length).toBe(0);
    expect([...ed.selection]).toEqual([b]);
  });

  it("Esc with text keeps the shape and ends the session", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    type(ed, "Step 2");
    editKey(ed, "Escape");
    expect(ed.store.getShape(b)).toBeTruthy();
    expect(ed.build).toBeNull();
    expect([...ed.selection]).toEqual([b]);
  });

  it("Alt+Arrow past an empty new shape keeps it", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    alt(ed, "right");
    editKey(ed, "Escape"); // removes C only
    expect(ed.store.getShape(b)).toBeTruthy();
    expect([...ed.selection]).toEqual([b]);
  });

  it("stopping the edit (pointer down on the canvas) ends the session", () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 0, 400));
    alt(ed, "bottom", true, "canvas"); // fork at A
    ed.textEditor.stop(); // what pointer down does first
    expect(ed.build).toBeNull();
    ed.setSelection(["shape:aaaaaa02"]);
    alt(ed, "right", false, "canvas");
    expect(ends(ed).at(-1)![0]).toBe("shape:aaaaaa02");
  });

  it("three creates make three undo steps", () => {
    const ed = mk();
    ready(ed);
    const before = ed.store.undoManager.undoStack.length;
    alt(ed, "right", false, "canvas");
    alt(ed, "right");
    alt(ed, "right");
    ed.textEditor.stop();
    expect(ed.store.undoManager.undoStack.length).toBe(before + 3);
    ed.undo();
    expect(nonArrows(ed)).toHaveLength(3);
  });

  it("Alt+Arrow with nothing selected does nothing and does not preventDefault", () => {
    const ed = mk();
    ed.setTool("select");
    ed.store.put([geo(A)]);
    const e = alt(ed, "left", false, "canvas");
    expect(e.defaultPrevented).toBe(false);
    expect(ed.store.shapes()).toHaveLength(1);
  });

  it("Alt+Arrow on a locked shape toasts and creates nothing", async () => {
    const ed = mk();
    ed.setTool("select");
    ed.store.put([geo(A, 0, 0, { isLocked: true })]);
    ed.setSelection([A]);
    const e = alt(ed, "right", false, "canvas");
    expect(e.defaultPrevented).toBe(true);
    expect(ed.store.shapes()).toHaveLength(1);
    await tick();
    expect(ed.getUi().toast).toMatch(/locked/);
  });

  it("Alt+Arrow on an arrow or multi-selection creates nothing but prevents default", () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 0, 400));
    ed.setSelection([A, "shape:aaaaaa02"]);
    expect(alt(ed, "right", false, "canvas").defaultPrevented).toBe(true);
    expect(ed.store.shapes()).toHaveLength(2);
  });

  it("Alt+Arrow on an ineligible selection says why instead of doing nothing silently", async () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 0, 400));
    ed.setSelection([A, "shape:aaaaaa02"]);
    alt(ed, "right", false, "canvas");
    await tick();
    expect(ed.getUi().toast).toBe("Select one shape or sticky to build from");
    // A single arrow: same hint.
    const ed2 = mk();
    ready(ed2, geo(A), geo("shape:aaaaaa02", 300, 0));
    alt(ed2, "right", false, "canvas");
    ed2.textEditor.stop();
    ed2.setSelection([arrows(ed2)[0]!.id]);
    expect(alt(ed2, "right", false, "canvas").defaultPrevented).toBe(true);
    expect(arrows(ed2)).toHaveLength(1);
    await tick();
    expect(ed2.getUi().toast).toBe("Select one shape or sticky to build from");
  });

  it("Alt+Arrow connects to the single eligible shape already in the slot instead of creating", () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 200, 0));
    alt(ed, "right", false, "canvas");
    expect(nonArrows(ed)).toHaveLength(2);
    expect(ends(ed)).toEqual([[A, "shape:aaaaaa02"]]);
    expect(ed.textEditor.editingId).toBe("shape:aaaaaa02");
    // Esc never removes an existing shape.
    editKey(ed, "Escape");
    expect(ed.store.getShape("shape:aaaaaa02")).toBeTruthy();
  });

  it("does not add a second arrow when they are already joined", () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 200, 0));
    alt(ed, "right", false, "canvas");
    ed.textEditor.stop();
    ed.setSelection([A]);
    alt(ed, "right", false, "canvas");
    expect(arrows(ed)).toHaveLength(1);
  });

  it("does not move into a shape hidden from this user (private mode)", () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 200, 0, { meta: { secret: true } }));
    ed.setHidden((s) => s.meta.secret === true);
    alt(ed, "right", false, "canvas");
    expect(ed.textEditor.editingId).not.toBe("shape:aaaaaa02");
    expect(nonArrows(ed)).toHaveLength(3);
  });

  it("creates past the slot when two shapes sit in it", () => {
    const ed = mk();
    ready(ed, geo(A), geo("shape:aaaaaa02", 180, -40, { props: { ...geo(A).props, w: 40, h: 40 } }), geo("shape:aaaaaa03", 240, 40, { props: { ...geo(A).props, w: 40, h: 40 } }));
    alt(ed, "right", false, "canvas");
    expect(nonArrows(ed)).toHaveLength(4);
  });

  it("new arrows use the current arrow style, not hard-coded black", () => {
    const ed = mk();
    ready(ed);
    Object.assign(ed.typeStyles.arrow, { kind: "elbow", color: "blue" });
    alt(ed, "right", false, "canvas");
    expect(arrows(ed)[0]!.props).toMatchObject({ kind: "elbow", color: "blue" });
  });

  it("Shift+click on a hover dot starts a fork session", () => {
    const ed = mk();
    ready(ed);
    ed.quickCreate(A, "right", { mode: "fork" });
    expect(ed.build?.fork).toBe(A);
    ed.buildNext("right");
    expect(ends(ed).map(([f]) => f)).toEqual([A, A]);
  });

  it("dot ghost and click use the fork spot with Shift or from the session's fork shape", () => {
    const ed = mk();
    ready(ed);
    expect(ed.quickMode(A, false)).toBe("chain");
    expect(ed.quickMode(A, true)).toBe("fork");
    ed.quickCreate(A, "right", { mode: "fork" });
    expect(ed.quickMode(A, false)).toBe("fork");
    expect(ed.quickMode(ed.build!.current, false)).toBe("chain");
  });

  it("a plain hover dot click starts a chain session", () => {
    const ed = mk();
    ready(ed);
    const b = ed.quickCreate(A, "right")!;
    expect(ed.build).toMatchObject({ fork: null, current: b, prev: A });
  });

  it("remote deletion of the fork shape ends the session", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "bottom", true, "canvas");
    ed.store.delete([A]);
    expect(ed.build).toBeNull();
  });

  it("ensureVisible pans only when the box is off screen", () => {
    const ed = mk();
    ed.width = 800;
    ed.height = 600;
    ed.setCamera({ x: 0, y: 0, z: 1 });
    ed.ensureVisible({ x: 100, y: 100, w: 100, h: 60 });
    expect(ed.camera).toMatchObject({ x: 0, y: 0 });
    ed.ensureVisible({ x: 900, y: 100, w: 100, h: 60 });
    expect(ed.camera.x).toBe(800 - 48 - 1000);
    expect(ed.camera.y).toBe(0);
  });

  it("plain and Shift arrows still nudge", () => {
    const ed = mk();
    ready(ed);
    canvasKey(ed, "ArrowRight");
    canvasKey(ed, "ArrowDown", { shiftKey: true });
    expect(ed.store.getShape(A)).toMatchObject({ x: 1, y: 10 });
    expect(ed.store.shapes()).toHaveLength(1);
  });

  it("Cmd/Ctrl+Enter commits the text and ends the session", () => {
    const ed = mk();
    ready(ed);
    alt(ed, "right", false, "canvas");
    const b = ed.textEditor.editingId!;
    editKey(ed, "Enter", { ctrlKey: true });
    expect(ed.build).toBeNull();
    expect(ed.store.getShape(b)).toBeTruthy();
  });
});
