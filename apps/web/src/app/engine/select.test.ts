import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor, type PointerInfo } from "./editor";
import { setPlatformForTests } from "./platform";
import * as tools from "./tools";
import * as cmd from "./commands";

// Multi-select: click matrix, marquee modes, click order, Mac Ctrl-click.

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
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  ed.setTool("select");
  editors.push(ed);
  return ed;
}

const id = (n: number) => `shape:multi${String(n).padStart(3, "0")}`;
/** 100x100 sticky at (n*200, 0). */
const sticky = (n: number, extra: Partial<ShapeOf<"sticky">> = {}): ShapeOf<"sticky"> => ({
  id: id(n), type: "sticky", parentId: "page:main", index: `a${n}`, x: n * 200, y: 0,
  rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 100, color: "yellow", size: "m", align: "middle", text: "" },
  ...extra,
});
const grouped = (n: number, g: string) => sticky(n, { meta: { groupId: g } });
const center = (n: number) => ({ x: n * 200 + 50, y: 50 });

type Mods = { shift?: boolean; alt?: boolean; toggle?: boolean; mod?: boolean };
const ptr = (p: { x: number; y: number }, m: Mods = {}): PointerInfo => ({
  screen: p, page: p, shift: !!m.shift, alt: !!m.alt, mod: !!(m.mod ?? m.toggle), toggle: !!m.toggle,
  button: 0, pointerType: "mouse", pressure: 0.5, coalesced: [],
});

/** Pointer down then up at the same spot. */
function click(ed: Editor, n: number | { x: number; y: number }, m: Mods = {}) {
  const p = typeof n === "number" ? center(n) : n;
  const it = tools.startInteraction(ed, ptr(p, m));
  it?.up(ptr(p, m));
}

/** Marquee from a to b; `mods` per move. */
function marquee(ed: Editor, a: { x: number; y: number }, b: { x: number; y: number }, down: Mods = {}, move: Mods = down) {
  const it = tools.startInteraction(ed, ptr(a, down))!;
  it.move(ptr(b, move));
  return it;
}

const sel = (ed: Editor) => [...ed.selection];
const flush = () => new Promise<void>((r) => queueMicrotask(r));

describe("click matrix", () => {
  it("toggle-click adds a shape", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    click(ed, 1);
    click(ed, 2, { toggle: true });
    expect(sel(ed)).toEqual([id(1), id(2)]);
  });

  it("toggle-click on a selected shape removes it on up", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    click(ed, 1);
    click(ed, 2, { toggle: true });
    const it = tools.startInteraction(ed, ptr(center(1), { toggle: true }))!;
    expect(sel(ed)).toEqual([id(1), id(2)]); // nothing on down
    it.up(ptr(center(1), { toggle: true }));
    expect(sel(ed)).toEqual([id(2)]);
  });

  it("toggle-drag on a selected shape moves the whole selection and keeps it selected", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    click(ed, 1);
    click(ed, 2, { toggle: true });
    const it = tools.startInteraction(ed, ptr(center(1), { toggle: true }))!;
    const to = { x: center(1).x + 40, y: center(1).y + 30 };
    it.move(ptr(to, { toggle: true }));
    it.up(ptr(to, { toggle: true }));
    expect(sel(ed)).toEqual([id(1), id(2)]);
    expect(ed.store.getShape(id(1))!.x).toBe(240);
    expect(ed.store.getShape(id(2))!.x).toBe(440);
  });

  it("shift-click still toggles", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    click(ed, 1);
    click(ed, 2, { shift: true });
    expect(sel(ed)).toEqual([id(1), id(2)]);
    click(ed, 1, { shift: true });
    expect(sel(ed)).toEqual([id(2)]);
  });

  it("click a grouped shape selects the group; alt-click selects only that shape", () => {
    const ed = mk();
    ed.store.put([grouped(1, "g"), grouped(2, "g"), sticky(3)]);
    click(ed, 1);
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
    click(ed, 3);
    click(ed, 2, { alt: true });
    expect(sel(ed)).toEqual([id(2)]);
  });

  it("alt-drag moves only the picked group member", () => {
    const ed = mk();
    ed.store.put([grouped(1, "g"), grouped(2, "g")]);
    const it = tools.startInteraction(ed, ptr(center(1), { alt: true }))!;
    it.move(ptr({ x: center(1).x + 50, y: 50 }, { alt: true }));
    it.up(ptr({ x: center(1).x + 50, y: 50 }, { alt: true }));
    expect(ed.store.getShape(id(1))!.x).toBe(250);
    expect(ed.store.getShape(id(2))!.x).toBe(400);
  });

  it("alt-drag on a member of a selected group moves only that member", () => {
    const ed = mk();
    ed.store.put([grouped(1, "g"), grouped(2, "g")]);
    click(ed, 1);
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
    const it = tools.startInteraction(ed, ptr(center(1), { alt: true }))!;
    expect(sel(ed)).toEqual([id(1)]);
    it.move(ptr({ x: center(1).x + 50, y: 50 }, { alt: true }));
    it.up(ptr({ x: center(1).x + 50, y: 50 }, { alt: true }));
    expect(ed.store.getShape(id(1))!.x).toBe(250);
    expect(ed.store.getShape(id(2))!.x).toBe(400);
  });

  it("alt+shift-click toggles one group member", () => {
    const ed = mk();
    ed.store.put([grouped(1, "g"), grouped(2, "g"), sticky(3)]);
    click(ed, 3);
    click(ed, 1, { alt: true, shift: true });
    expect(sel(ed)).toEqual([id(3), id(1)]);
    click(ed, 1, { alt: true, toggle: true });
    expect(sel(ed)).toEqual([id(3)]);
  });

  it("after alt-click, a plain click on the same shape selects the whole group", () => {
    const ed = mk();
    ed.store.put([grouped(1, "g"), grouped(2, "g")]);
    click(ed, 1, { alt: true });
    expect(sel(ed)).toEqual([id(1)]);
    click(ed, 1);
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
  });

  it("toggle-click on a link badge does not open the link; a plain click still does", () => {
    const ed = mk();
    ed.store.put([sticky(1, { props: { w: 100, h: 100, color: "yellow", size: "m", align: "middle", text: "", link: "https://example.com" } })]);
    const s = ed.store.getShape(id(1))!;
    const badge = vi.spyOn(ed, "badgeAt").mockReturnValue({ shape: s, kind: "link" });
    const open = vi.spyOn(ed, "openLink").mockImplementation(() => {});
    click(ed, 1, { toggle: true });
    click(ed, 1, { shift: true });
    click(ed, 1, { alt: true });
    expect(open).not.toHaveBeenCalled();
    click(ed, 1);
    expect(open).toHaveBeenCalledTimes(1);
    badge.mockRestore();
  });

  it("toggle-click on empty canvas keeps the selection; plain click clears", () => {
    const ed = mk();
    ed.store.put([sticky(1)]);
    click(ed, 1);
    click(ed, { x: 5000, y: 5000 }, { toggle: true });
    expect(sel(ed)).toEqual([id(1)]);
    click(ed, { x: 5000, y: 5000 }, { alt: true });
    expect(sel(ed)).toEqual([id(1)]);
    click(ed, { x: 5000, y: 5000 });
    expect(sel(ed)).toEqual([]);
  });

  it("shift-click a locked shape toggles it", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2, { isLocked: true })]);
    click(ed, 1);
    click(ed, 2, { shift: true });
    expect(sel(ed)).toEqual([id(1), id(2)]);
    click(ed, 2, { shift: true });
    expect(sel(ed)).toEqual([id(1)]);
  });

  it("shift-drag from a locked shape keeps the locked shape it just added", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2, { isLocked: true }), sticky(3)]);
    click(ed, 1);
    const it = tools.startInteraction(ed, ptr(center(2), { shift: true }))!;
    it.move(ptr({ x: 700, y: 150 }, { shift: true }));
    it.up(ptr({ x: 700, y: 150 }, { shift: true }));
    expect(sel(ed)).toEqual([id(1), id(2), id(3)]);
  });
});

describe("click order", () => {
  it("three toggle-clicks give orderedSelection in click order and selectionOrdered true", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    click(ed, 3);
    click(ed, 1, { toggle: true });
    click(ed, 2, { shift: true });
    expect(ed.selectionOrdered).toBe(true);
    expect(ed.orderedSelection()).toEqual([id(3), id(1), id(2)]);
  });

  it("removing the middle pick keeps the rest in order and ordered", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    click(ed, 3);
    click(ed, 1, { toggle: true });
    click(ed, 2, { toggle: true });
    click(ed, 1, { toggle: true });
    expect(ed.orderedSelection()).toEqual([id(3), id(2)]);
  });

  it("marquee add makes selectionOrdered false and orderedSelection null", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    click(ed, 1);
    const it = marquee(ed, { x: 350, y: -10 }, { x: 700, y: 120 }, { shift: true });
    it.up(ptr({ x: 700, y: 120 }));
    expect(sel(ed)).toEqual([id(1), id(2), id(3)]);
    expect(ed.selectionOrdered).toBe(false);
    expect(ed.orderedSelection()).toBeNull();
  });

  it("select all is not ordered; a plain click afterwards is ordered again", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    click(ed, 1);
    ed.selectAll();
    expect(ed.selectionOrdered).toBe(false);
    click(ed, 2);
    expect(ed.orderedSelection()).toEqual([id(2)]);
  });

  it("a clicked group is one pick with z-ordered members", () => {
    const ed = mk();
    // Member 2 sits below member 1 in z.
    ed.store.put([sticky(5), { ...grouped(1, "g"), index: "a9" }, { ...grouped(2, "g"), index: "a7" }]);
    click(ed, 5);
    click(ed, 1, { toggle: true });
    expect(ed.orderedSelection()).toEqual([id(5), id(2), id(1)]);
  });

  it("deleting a selected shape keeps the flag for the rest", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    click(ed, 1);
    click(ed, 2, { toggle: true });
    click(ed, 3, { toggle: true });
    ed.store.delete([id(2)]);
    expect(ed.orderedSelection()).toEqual([id(1), id(3)]);
  });

  it("UiState.selectionOrdered updates when only the flag changes", async () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    ed.setSelection([id(1), id(2)]);
    await flush();
    expect(ed.getUi().selectionOrdered).toBe(false);
    expect(ed.getUi().selectionCount).toBe(2);
    ed.pick([id(1), id(2)], "replace"); // same ids, now picked
    await flush();
    expect(ed.getUi().selectionOrdered).toBe(true);
  });

  it("setSelection keeps the order of ids already selected", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    ed.pick([id(2)], "replace");
    ed.pick([id(1)], "add");
    ed.setSelection([id(3), id(1), id(2)]);
    expect(sel(ed)).toEqual([id(2), id(1), id(3)]);
  });
});

describe("marquee modes", () => {
  it("marqueeResult pure cases", () => {
    expect(tools.marqueeResult(["a", "b"], ["c"], "replace")).toEqual(["c"]);
    expect(tools.marqueeResult(["a", "b"], ["b", "c"], "add")).toEqual(["a", "b", "c"]);
    expect(tools.marqueeResult(["a", "b"], ["b", "c"], "subtract")).toEqual(["a"]);
    expect(tools.marqueeResult([], ["x"], "subtract")).toEqual([]);
  });

  it("replace, add with shift, add with toggle, subtract with alt", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    const box = (a: number, b: number) => [{ x: a * 200 - 10, y: -10 }, { x: b * 200 + 110, y: 110 }] as const;

    click(ed, 1);
    marquee(ed, ...box(2, 2)).up(ptr({ x: 0, y: 0 }));
    expect(sel(ed)).toEqual([id(2)]);

    click(ed, 1);
    marquee(ed, ...box(2, 2), { shift: true }).up(ptr({ x: 0, y: 0 }));
    expect(sel(ed)).toEqual([id(1), id(2)]);

    click(ed, 1);
    marquee(ed, ...box(3, 3), { toggle: true }).up(ptr({ x: 0, y: 0 }));
    expect(sel(ed)).toEqual([id(1), id(3)]);

    ed.selectAll();
    marquee(ed, ...box(2, 3), { alt: true }).up(ptr({ x: 0, y: 0 }));
    expect(sel(ed)).toEqual([id(1)]);
  });

  it("switching from add to subtract mid-drag recomputes from the pointer-down selection", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    click(ed, 1);
    click(ed, 2, { shift: true });
    const it = tools.startInteraction(ed, ptr({ x: 390, y: -10 }, { shift: true }))!;
    it.move(ptr({ x: 710, y: 110 }, { shift: true }));
    expect(sel(ed)).toEqual([id(1), id(2), id(3)]);
    it.move(ptr({ x: 710, y: 110 }, { alt: true }));
    expect(sel(ed)).toEqual([id(1)]);
    it.move(ptr({ x: 710, y: 110 }));
    expect(sel(ed)).toEqual([id(2), id(3)]);
  });

  it("add -> subtract -> add mid-drag keeps the pointer-down picks picked, in click order", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3), sticky(4)]);
    click(ed, 2);
    click(ed, 1, { toggle: true });
    const it = tools.startInteraction(ed, ptr({ x: 190, y: -10 }, { shift: true }))!;
    it.move(ptr({ x: 310, y: 110 }, { shift: true })); // boxes shape 1 only
    expect(sel(ed)).toEqual([id(2), id(1)]);
    expect(ed.selectionOrdered).toBe(true);
    it.move(ptr({ x: 310, y: 110 }, { alt: true }));
    expect(sel(ed)).toEqual([id(2)]);
    it.move(ptr({ x: 310, y: 110 }, { shift: true }));
    expect(sel(ed)).toEqual([id(2), id(1)]);
    expect(ed.orderedSelection()).toEqual([id(2), id(1)]);
    it.move(ptr({ x: 710, y: 110 }, { shift: true })); // a boxed new id is not picked
    expect(ed.selectionOrdered).toBe(false);
    it.move(ptr({ x: 310, y: 110 }, { shift: true }));
    expect(ed.selectionOrdered).toBe(true);
    it.move(ptr({ x: 510, y: 110 })); // replace: boxed ids are never picked
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
    expect(ed.selectionOrdered).toBe(false);
  });

  it("cancel restores the selection as of pointer down", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2), sticky(3)]);
    click(ed, 1);
    click(ed, 2, { toggle: true });
    const it = marquee(ed, { x: 590, y: -10 }, { x: 710, y: 110 }, { alt: true }, { alt: true });
    it.move(ptr({ x: -10, y: 110 }, { alt: true }));
    expect(sel(ed)).toEqual([]);
    it.cancel();
    expect(sel(ed)).toEqual([id(1), id(2)]);
    expect(ed.selectionOrdered).toBe(true);

    // A plain drag cleared the selection on down, so cancel leaves it empty.
    const plain = marquee(ed, { x: 590, y: -10 }, { x: 710, y: 110 });
    plain.cancel();
    expect(sel(ed)).toEqual([]);
  });
});

describe("pointer events", () => {
  const fire = (ed: Editor, type: string, init: MouseEventInit & { pointerId?: number }) => {
    const E = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
    const ev = new E(type, { bubbles: true, cancelable: true, ...init });
    if (!("pointerId" in ev) || (ev as PointerEvent).pointerId === undefined) Object.defineProperty(ev, "pointerId", { value: init.pointerId ?? 1 });
    if (!(ev as PointerEvent).pointerType) Object.defineProperty(ev, "pointerType", { value: "mouse" });
    ed.overlayCanvas.dispatchEvent(ev);
  };
  const at = (n: number) => ({ clientX: center(n).x, clientY: center(n).y });

  it("modifier double-click does not start the text editor", () => {
    const ed = mk();
    ed.store.put([sticky(1)]);
    const start = vi.spyOn(ed.textEditor, "start");
    for (const mods of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }]) {
      for (let i = 0; i < 2; i++) {
        fire(ed, "pointerdown", { ...at(1), ...mods, button: 0 });
        fire(ed, "pointerup", { ...at(1), ...mods, button: 0 });
      }
    }
    expect(start).not.toHaveBeenCalled();
    // Empty canvas: no sticky is created.
    for (let i = 0; i < 2; i++) {
      fire(ed, "pointerdown", { clientX: 3000, clientY: 3000, shiftKey: true, button: 0 });
      fire(ed, "pointerup", { clientX: 3000, clientY: 3000, shiftKey: true, button: 0 });
    }
    expect(ed.store.shapes()).toHaveLength(1);
  });

  it("mac ctrl-click: pointerdown starts no interaction and does not change the selection", () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    ed.pick([id(1)], "replace");
    fire(ed, "pointerdown", { ...at(2), ctrlKey: true, button: 0 });
    expect(ed.interaction).toBeNull();
    expect(sel(ed)).toEqual([id(1)]);
    fire(ed, "pointerup", { ...at(2), ctrlKey: true, button: 0 });
    expect(sel(ed)).toEqual([id(1)]);
  });

  it("mac ctrl-click: contextmenu after pointerdown opens the menu request", () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.store.put([sticky(1)]);
    const reqs: unknown[] = [];
    ed.subscribeContextMenu((r) => reqs.push(r));
    fire(ed, "pointerdown", { ...at(1), ctrlKey: true, button: 0 });
    fire(ed, "contextmenu", { ...at(1), ctrlKey: true, button: 0 });
    expect(reqs).toHaveLength(1);
    expect(sel(ed)).toEqual([id(1)]);
  });

  it("mac ctrl-click: contextmenu before pointerdown opens it too", () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.store.put([sticky(1)]);
    const reqs: unknown[] = [];
    ed.subscribeContextMenu((r) => reqs.push(r));
    fire(ed, "contextmenu", { ...at(1), ctrlKey: true, button: 0 });
    fire(ed, "pointerdown", { ...at(1), ctrlKey: true, button: 0 });
    fire(ed, "pointerup", { ...at(1), ctrlKey: true, button: 0 });
    expect(reqs).toHaveLength(1);
    expect(sel(ed)).toEqual([id(1)]);
    expect(ed.interaction).toBeNull();
  });

  it("non-mac ctrl-click toggles", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    ed.pick([id(1)], "replace");
    fire(ed, "pointerdown", { ...at(2), ctrlKey: true, button: 0 });
    fire(ed, "pointerup", { ...at(2), ctrlKey: true, button: 0 });
    expect(sel(ed)).toEqual([id(1), id(2)]);
  });

  it("mac cmd-click toggles, mac ctrl does not count as toggle", () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.store.put([sticky(1), sticky(2)]);
    ed.pick([id(1)], "replace");
    fire(ed, "pointerdown", { ...at(2), metaKey: true, button: 0 });
    fire(ed, "pointerup", { ...at(2), metaKey: true, button: 0 });
    expect(sel(ed)).toEqual([id(1), id(2)]);
  });
});

describe("locked group members (#99)", () => {
  // Group g: 1 and 2 unlocked, 3 locked.
  const setup = () => {
    const ed = mk();
    ed.store.put([grouped(1, "g"), grouped(2, "g"), sticky(3, { isLocked: true, meta: { groupId: "g" } }), sticky(4)]);
    return ed;
  };

  it("a marquee over one member selects the unlocked members only", () => {
    const ed = setup();
    marquee(ed, { x: 190, y: -10 }, { x: 310, y: 110 }).up(ptr({ x: 0, y: 0 }));
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
  });

  it("a click on a member selects the unlocked members only", () => {
    const ed = setup();
    click(ed, 1);
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
    click(ed, 4);
    click(ed, 2, { shift: true });
    expect(sel(ed).sort()).toEqual([id(1), id(2), id(4)]);
  });

  it("a click on the locked member still selects just that shape", () => {
    const ed = setup();
    click(ed, 3);
    expect(sel(ed)).toEqual([id(3)]);
  });

  it("agrees with Select same type and Frame contents", () => {
    const ed = setup();
    click(ed, 4);
    cmd.selectSameType(ed);
    const sameType = sel(ed).sort();
    expect(sameType).toEqual([id(1), id(2), id(4)]);
    click(ed, 1);
    expect(sel(ed).every((x) => sameType.includes(x))).toBe(true);
  });

  it("context menu on a member and focusItem leave locked members out", () => {
    const ed = setup();
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: center(2).x, clientY: center(2).y });
    ed.overlayCanvas.dispatchEvent(ev);
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
    ed.setSelection([]);
    cmd.focusItem(ed, id(1));
    expect(sel(ed).sort()).toEqual([id(1), id(2)]);
    // A linked locked shape is still selected itself, with its group.
    ed.setSelection([]);
    cmd.focusItem(ed, id(3));
    expect(sel(ed).sort()).toEqual([id(1), id(2), id(3)]);
  });
});

describe("canSelect (#188)", () => {
  it("one rule: hidden never, locked only with includeLocked", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2, { isLocked: true }), sticky(3)]);
    ed.setHidden((s) => s.id === id(3));
    const shapes = [1, 2, 3].map((n) => ed.store.getShape(id(n))!);
    expect(shapes.map((s) => ed.canSelect(s))).toEqual([true, true, false]);
    expect(shapes.map((s) => ed.canSelect(s, { includeLocked: false }))).toEqual([true, false, false]);
  });

  it("Select all and Invert share it: no locked, no hidden", () => {
    const ed = mk();
    ed.store.put([sticky(1), sticky(2, { isLocked: true }), sticky(3), sticky(4)]);
    ed.setHidden((s) => s.id === id(3));
    ed.selectAll();
    expect(sel(ed).sort()).toEqual([id(1), id(4)]);
    ed.setSelection([id(1)]);
    cmd.invertSelection(ed);
    expect(sel(ed)).toEqual([id(4)]);
  });
});
