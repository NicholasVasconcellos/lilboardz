import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { MatrixDef, matrixAggregate, matrixKind } from "@open-board/schema/engage";
import { BoardStore } from "../store";
import { Editor, type PointerInfo } from "./editor";
import * as tools from "./tools";
import { activityPinAt, activityPinCount, activityPinLabel, layoutActivity } from "./activityCard";
import { matrixCardLayout } from "../../engage/kinds/matrix/card";

// Pinned focus on a matrix card (plan 07 3.2, #134): keys 1-9 / 0, tap, Escape.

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

const live = { liveSessionId: "s1", joinUrl: null, participants: null };
function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  ed.setTool("select");
  ed.setEngageCard(live);
  editors.push(ed);
  return ed;
}

const def = MatrixDef.parse(matrixKind.examples.def);
const results = matrixAggregate(def, [
  { key: "a", env: { rev: 0, at: 1, data: { places: [["dark01", 10, 90], ["offl01", 80, 20]] } } },
  { key: "b", env: { rev: 0, at: 1, data: { places: [["dark01", 30, 70]] } } },
]);
const CARD = "shape:mxpin001";
const card = (hidden = false, id = CARD, x = 0): ShapeOf<"activity"> => ({
  id, typeName: "shape", type: "activity", parentId: "page:main", index: "a1",
  x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 520, h: 600, def },
  results: { session: "s1", rev: 0, state: "open", hidden, respondents: 2, data: results },
}) as unknown as ShapeOf<"activity">;
const sticky = (): ShapeOf<"sticky"> => ({
  id: "shape:mxpin002", type: "sticky", parentId: "page:main", index: "a2", x: 2000, y: 0,
  rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 100, color: "yellow", size: "m", align: "middle", text: "" },
}) as ShapeOf<"sticky">;

const ptr = (p: { x: number; y: number }, pointerType = "touch"): PointerInfo => ({
  screen: p, page: p, shift: false, alt: false, mod: false, toggle: false,
  button: 0, pointerType, pressure: 0.5, coalesced: [],
}) as PointerInfo;
function tap(ed: Editor, p: { x: number; y: number }) {
  tools.startInteraction(ed, ptr(p))?.up(ptr(p));
}
const key = (k: string) => new KeyboardEvent("keydown", { key: k, code: k === "Escape" ? "Escape" : `Digit${k}`, bubbles: true, cancelable: true });
/** Page point of item `i`'s legend row on the card. */
function legendRow(s: ShapeOf<"activity">, i: number) {
  const body = layoutActivity({ x: s.x, y: s.y, w: s.props.w, h: s.props.h }, def.title).body;
  const r = matrixCardLayout(def, results, body).rows[i]!;
  return { x: r.x + 30, y: r.y + 9 };
}

describe("card pin helpers", () => {
  it("count, hit and label; hidden or draft cards can't pin", () => {
    expect(activityPinCount(card(), live)).toBe(def.items.length);
    expect(activityPinCount(card(true), live)).toBe(0);
    expect(activityPinCount({ ...card(), results: null } as ShapeOf<"activity">, live)).toBe(0);
    expect(activityPinAt(card(), { zoom: 1, engage: live }, legendRow(card(), 1))).toBe(1);
    expect(activityPinAt(card(), { zoom: 1, engage: live }, { x: -10, y: -10 })).toBeNull();
    expect(activityPinLabel(card(), live, 0)).toBe("1. Dark mode · Effort 20 · Impact 80 · 2 answers");
  });
});

describe("pinning on the board", () => {
  it("keys 1-9 pin an item of the selected card; same key again or Escape clears", async () => {
    const ed = mk();
    ed.store.put([card()]);
    // Not selected: the key does nothing (and is not taken).
    const e0 = key("2");
    expect(ed.keymap.dispatchBoard(e0)).toBe(false);
    expect(ed.cardPin).toBeNull();
    ed.setSelection([CARD]);
    const e1 = key("2");
    expect(ed.keymap.dispatchBoard(e1)).toBe(true);
    expect(e1.defaultPrevented).toBe(true);
    expect(ed.cardPin).toMatchObject({ id: CARD, item: 1 });
    expect(ed.cardPin!.label).toContain("2. ");
    await Promise.resolve();
    expect(ed.getUi().cardPin?.item).toBe(1);
    ed.keymap.dispatchBoard(key("2"));
    expect(ed.cardPin).toBeNull();
    ed.keymap.dispatchBoard(key("1"));
    expect(ed.cardPin?.item).toBe(0);
    // Escape clears the pin first; the card stays selected.
    ed.keymap.run("edit.escape");
    expect(ed.cardPin).toBeNull();
    expect([...ed.selection]).toEqual([CARD]);
    ed.keymap.run("edit.escape");
    expect(ed.selection.size).toBe(0);
  });

  it("a key past the item count is not handled", () => {
    const ed = mk();
    ed.store.put([card()]);
    ed.setSelection([CARD]);
    expect(ed.keymap.dispatchBoard(key("9"))).toBe(false);
    expect(ed.keymap.dispatchBoard(key("0"))).toBe(false);
    expect(ed.cardPin).toBeNull();
  });

  it("tap on a legend row of the selected card pins it; again clears; first tap only selects", () => {
    const ed = mk();
    ed.store.put([card()]);
    const row = legendRow(card(), 2);
    tap(ed, row);
    expect([...ed.selection]).toEqual([CARD]);
    expect(ed.cardPin).toBeNull();
    tap(ed, row);
    expect(ed.cardPin).toMatchObject({ id: CARD, item: 2 });
    tap(ed, row);
    expect(ed.cardPin).toBeNull();
  });

  it("selecting something else, or a hidden card, clears or refuses the pin", () => {
    const ed = mk();
    ed.store.put([card(), sticky()]);
    ed.setSelection([CARD]);
    ed.pinCardItem(0);
    expect(ed.cardPin).not.toBeNull();
    ed.setSelection([CARD, "shape:mxpin002"]);
    expect(ed.cardPin).toBeNull();
    ed.setSelection([CARD]);
    ed.pinCardItem(0);
    ed.setSelection(["shape:mxpin002"]);
    expect(ed.cardPin).toBeNull();
    ed.store.put([card(true)]);
    ed.setSelection([CARD]);
    expect(ed.pinCardItem(0)).toBe(false);
  });

  it("the pin goes when its card is deleted, hidden, rotated or the tool changes; new answers refresh the label (#204 review)", () => {
    const ed = mk();
    const pinned = () => {
      ed.store.put([card()]);
      ed.setSelection([CARD]);
      expect(ed.pinCardItem(0)).toBe(true);
    };
    pinned();
    ed.store.delete([CARD]);
    expect(ed.cardPin).toBeNull();
    pinned();
    ed.store.put([card(true)]);
    expect(ed.cardPin).toBeNull();
    pinned();
    ed.store.put([{ ...card(), rotation: 0.3 }]);
    expect(ed.cardPin).toBeNull();
    pinned();
    ed.setTool("hand");
    expect(ed.cardPin).toBeNull();
    ed.setTool("select");
    pinned();
    const more = matrixAggregate(def, [
      { key: "a", env: { rev: 0, at: 1, data: { places: [["dark01", 10, 90]] } } },
      { key: "b", env: { rev: 0, at: 1, data: { places: [["dark01", 30, 70]] } } },
      { key: "c", env: { rev: 0, at: 1, data: { places: [["dark01", 50, 50]] } } },
    ]);
    ed.store.put([{ ...card(), results: { ...card().results!, respondents: 3, data: more } } as ShapeOf<"activity">]);
    expect(ed.cardPin?.label).toBe(activityPinLabel(ed.store.getShape(CARD) as ShapeOf<"activity">, live, 0));
    expect(ed.cardPin?.label).toContain("3 answers");
    // Escape then deselects, not a stale pin.
    ed.store.delete([CARD]);
    ed.keymap.run("edit.escape");
    expect(ed.cardPin).toBeNull();
  });

  it("narrowing a multi-selection by tapping the card only selects it (#204 review)", () => {
    const ed = mk();
    ed.store.put([card(), sticky()]);
    ed.setSelection([CARD, "shape:mxpin002"]);
    tap(ed, legendRow(card(), 1));
    expect([...ed.selection]).toEqual([CARD]);
    expect(ed.cardPin).toBeNull();
  });
});
