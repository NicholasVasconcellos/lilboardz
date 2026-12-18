import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parseRecord, registerKind, type ShapeOf } from "@open-board/schema";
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
import { ArrowCreateInteraction, ArrowHandleInteraction, CreateBoxInteraction, ElbowSegmentInteraction, TranslateInteraction } from "./tools";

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
  screen: { x, y }, page: { x, y }, shift: false, alt: false, mod: false, button: 0,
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
