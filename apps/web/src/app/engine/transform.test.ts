import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ACTIVITY_MIN_H, ACTIVITY_MIN_W, JOINCARD_MIN, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import { hitOutline, shapeParts } from "@open-board/shapes";
import { BoardStore } from "../store";
import { Editor, type PointerInfo } from "./editor";
import { canTurn, normalizeRotation, snapAngle, toDegrees } from "./transform";
import { FreeRotateInteraction, ResizeInteraction } from "./tools";
import { canRotate } from "./shapes";
import { handleCommandKey } from "./commands";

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
const base = { parentId: "page:main" as const, rotation: 0, opacity: 1, isLocked: false, meta: {} };
const geo = (id: string, x: number, y: number, index = "a0"): ShapeOf<"geo"> => ({
  ...base, id, index, type: "geo", x, y,
  props: { w: 100, h: 50, geo: "triangle", color: "black", fill: "none", dash: "solid", size: "m", align: "middle", text: "" },
});
const ptr = (x: number, y: number, shift = false): PointerInfo => ({
  screen: { x, y }, page: { x, y }, shift, alt: false, mod: false, button: 0,
  pointerType: "mouse", pressure: 0.5, coalesced: [],
});
const DEG = Math.PI / 180;

describe("angles", () => {
  it("normalizes into [0, 360) and keeps 45° steps exact", () => {
    expect(normalizeRotation(-Math.PI / 2)).toBe((3 * Math.PI) / 2);
    expect(normalizeRotation(Math.PI * 4)).toBe(0);
    expect(normalizeRotation(Math.PI / 4 + 1e-12)).toBe(Math.PI / 4);
    expect(toDegrees(-90 * DEG)).toBe(270);
  });
  it("free rotate snaps to every 45° nearby, 15° with shift", () => {
    expect(snapAngle(43 * DEG)).toBeCloseTo(45 * DEG);
    expect(snapAngle(30 * DEG)).toBeCloseTo(30 * DEG);
    expect(snapAngle(93 * DEG)).toBeCloseTo(90 * DEG);
    expect(snapAngle(22 * DEG, { fine: true })).toBeCloseTo(15 * DEG);
  });
});

describe("mirrored geometry", () => {
  it("flipY puts the triangle's apex at the bottom; text area follows", () => {
    expect(shapeParts("triangle", 100, 50).body[0]).toEqual(["M", 50, 0]);
    const flipped = hitOutline("triangle", 100, 50, false, true);
    expect(flipped.some((p) => p.x === 50 && p.y === 50)).toBe(true);
    const t = shapeParts("triangle", 100, 50).text;
    const ft = shapeParts("triangle", 100, 50, false, true).text;
    expect(ft.y).toBeCloseTo(50 - t.y - t.h);
  });
});

describe("rotate & flip commands", () => {
  it("rotates the selection around its center in one undo step", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01", 0, 0, "a0"), geo("shape:aaaaaa02", 200, 0, "a1")]);
    ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02"]);
    ed.rotateSelection(90);
    const a = ed.store.getShape("shape:aaaaaa01")!;
    expect(a.rotation).toBe(Math.PI / 2);
    // Pivot (150, 25): a's center (50, 25) swings to (150, -75).
    expect(a.x).toBeCloseTo(100);
    expect(a.y).toBeCloseTo(-100);
    ed.undo();
    expect(ed.store.getShape("shape:aaaaaa01")).toMatchObject({ x: 0, y: 0, rotation: 0 });
  });

  it("skips locked shapes and frames", () => {
    const ed = mk();
    ed.store.put([{ ...geo("shape:aaaaaa01", 0, 0), isLocked: true }]);
    ed.setSelection(["shape:aaaaaa01"]);
    expect(ed.turnable()).toEqual([]);
    ed.rotateSelection(90);
    ed.flipSelection("horizontal");
    expect(ed.store.getShape("shape:aaaaaa01")).toMatchObject({ rotation: 0, props: { w: 100 } });
    expect((ed.store.getShape("shape:aaaaaa01")!.props as Record<string, unknown>).flipX).toBeUndefined();
  });

  it("flip toggles flipX/flipY, mirrors rotation, and clears on a second flip", () => {
    const ed = mk();
    ed.store.put([{ ...geo("shape:aaaaaa01", 0, 0), rotation: 30 * DEG }]);
    ed.setSelection(["shape:aaaaaa01"]);
    ed.flipSelection("horizontal");
    let s = ed.store.getShape("shape:aaaaaa01") as ShapeOf<"geo">;
    expect(s.props.flipX).toBe(true);
    expect(s.rotation).toBeCloseTo(330 * DEG);
    expect(s.x).toBeCloseTo(0);
    ed.flipSelection("horizontal");
    s = ed.store.getShape("shape:aaaaaa01") as ShapeOf<"geo">;
    expect(s.props.flipX).toBeUndefined();
    expect(s.rotation).toBeCloseTo(30 * DEG);
    ed.flipSelection("vertical");
    expect((ed.store.getShape("shape:aaaaaa01") as ShapeOf<"geo">).props.flipY).toBe(true);
  });

  it("flipping a side-routed elbow negates the bend only across its segment", () => {
    const ed = mk();
    const arrow: ShapeOf<"arrow"> = {
      ...base, id: "shape:arrow001", type: "arrow", index: "a2", x: 0, y: 0,
      props: { start: { x: 0, y: 0 }, end: { x: 400, y: -200 }, bend: 20, kind: "elbow", color: "black", dash: "solid", size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
    };
    ed.store.put([geo("shape:aaaaaa01", 0, 0), geo("shape:aaaaaa02", 400, -300, "a1"), arrow]);
    ed.store.put([
      ed.makeBinding(arrow.id, "start", "shape:aaaaaa01", { x: 0.5, y: 0 }),
      ed.makeBinding(arrow.id, "end", "shape:aaaaaa02", { x: 0.5, y: 1 }),
    ]);
    // Top-to-bottom: vertical first, the bend moves a horizontal segment (y), though B is mostly to the side.
    expect(ed.geom(ed.store.getShape(arrow.id)!).bendAxis).toBe("y");
    ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02", arrow.id]);
    ed.flipSelection("horizontal");
    expect((ed.store.getShape(arrow.id) as ShapeOf<"arrow">).props.bend).toBe(20);
    ed.flipSelection("vertical");
    expect((ed.store.getShape(arrow.id) as ShapeOf<"arrow">).props.bend).toBe(-20);
  });

  it("set rotation resets to upright", () => {
    const ed = mk();
    ed.store.put([{ ...geo("shape:aaaaaa01", 0, 0), rotation: 1 }]);
    ed.setSelection(["shape:aaaaaa01"]);
    ed.setRotation(0);
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBe(0);
  });

  it("Shift+R / Shift+H run from the keyboard", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01", 0, 0)]);
    ed.setSelection(["shape:aaaaaa01"]);
    const key = (code: string, alt = false) =>
      handleCommandKey(ed, new KeyboardEvent("keydown", { code, shiftKey: true, altKey: alt }));
    expect(key("KeyR")).toBe(true);
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBe(Math.PI / 2);
    expect(key("KeyR", true)).toBe(true);
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBe(0);
    expect(key("KeyH")).toBe(true);
    expect((ed.store.getShape("shape:aaaaaa01") as ShapeOf<"geo">).props.flipX).toBe(true);
  });
});

describe("free rotate", () => {
  it("follows the pointer, snaps to 45°, and cancels back", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01", 0, 0)]);
    ed.setSelection(["shape:aaaaaa01"]);
    // Pivot (50, 25); start pointing right of it.
    const it = new FreeRotateInteraction(ed, { x: 150, y: 25 });
    it.move(ptr(50, 125)); // a quarter turn clockwise
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBeCloseTo(Math.PI / 2);
    expect(it.angle).toBeCloseTo(Math.PI / 2);
    it.move(ptr(50 + 100 * Math.cos(42 * DEG), 25 + 100 * Math.sin(42 * DEG))); // 42° snaps to 45°
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBeCloseTo(Math.PI / 4);
    it.move(ptr(50 + 100 * Math.cos(30 * DEG), 25 + 100 * Math.sin(30 * DEG))); // 30° stays free
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBeCloseTo(30 * DEG);
    it.cancel();
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBe(0);
  });

  it("starts from the menu and commits on click", () => {
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01", 0, 0)]);
    ed.setSelection(["shape:aaaaaa01"]);
    ed.startFreeRotate();
    expect(ed.interaction).toBeInstanceOf(FreeRotateInteraction);
    ed.interaction!.move(ptr(50, 125));
    ed.overlayCanvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 0, clientY: 0 }));
    expect(ed.interaction).toBeNull();
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).not.toBe(0);
  });
});

describe("engage cards: resize and rotation", () => {
  const card = (id: string, type: "activity" | "joincard"): ShapeRecord => ({
    ...base, id, index: "a1", type, x: 0, y: 0,
    props: type === "activity"
      ? { w: 480, h: 360, def: { kind: "future", title: "Q" } }
      : { w: 360, h: 420, hideQr: false },
  }) as ShapeRecord;

  it("resize clamps to the minimum size with the anchored edge kept", () => {
    const ed = mk();
    ed.store.put([card("shape:card0001", "activity"), card("shape:join0001", "joincard")]);
    ed.setSelection(["shape:card0001"]);
    let it = new ResizeInteraction(ed, "se");
    it.move(ptr(10, 10));
    let s = ed.store.getShape("shape:card0001")!;
    expect(s.props).toMatchObject({ w: ACTIVITY_MIN_W, h: ACTIVITY_MIN_H });
    expect({ x: s.x, y: s.y }).toEqual({ x: 0, y: 0 });
    // Dragging the west edge past the east one keeps the east edge put.
    it = new ResizeInteraction(ed, "w");
    it.move(ptr(ACTIVITY_MIN_W, 100));
    s = ed.store.getShape("shape:card0001")!;
    expect((s.props as { w: number }).w).toBe(ACTIVITY_MIN_W);
    expect(s.x).toBe(0);
    ed.setSelection(["shape:join0001"]);
    it = new ResizeInteraction(ed, "se");
    it.move(ptr(5, 5));
    expect(ed.store.getShape("shape:join0001")!.props).toMatchObject({ w: JOINCARD_MIN, h: JOINCARD_MIN });
  });

  it("cards never rotate", () => {
    const ed = mk();
    const a = card("shape:card0002", "activity"), j = card("shape:join0002", "joincard");
    ed.store.put([a, j]);
    expect(canTurn(a) || canTurn(j) || canRotate(a) || canRotate(j)).toBe(false);
    ed.setSelection([a.id, j.id]);
    expect(ed.turnable()).toHaveLength(0);
    ed.rotateSelection(90);
    expect(ed.store.getShape(a.id)!.rotation).toBe(0);
    // A rotation written by a peer is ignored when drawing and hit-testing.
    ed.store.update(a.id, { rotation: 1 });
    expect(ed.geom(ed.store.getShape(a.id)!).rotation).toBe(0);
  });
});
