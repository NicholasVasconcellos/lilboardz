import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { hideItem, setToolbarEditing, toolbarLayout } from "../prefs/toolbarLayout";
import { Toolbar } from "./Toolbar";
import { MainMenu, type MenuActions } from "./TopBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Item widths for the fake layout: geo is wider than the rest. */
const width = (el: Element) => (el.getAttribute("data-tb-id") === "geo" ? 60 : 40);
const BAR_Y = 500;
let barWidth = 600;

beforeAll(() => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => grad) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
  Element.prototype.animate ??= (() => ({})) as never;
});

let host: HTMLDivElement;
let root: Root;
let store: BoardStore;
let editor: Editor;
let rectSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  barWidth = 600;
  toolbarLayout.reset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  store = new BoardStore("tb", { persist: false });
  editor = new Editor(store, document.createElement("div"));
  // Lay bar items out left to right (no transforms), tray items on a row above the bar.
  rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const p = this.parentElement;
    if (this.classList.contains("ob-toolbar")) return new DOMRect(0, BAR_Y, barWidth, 48);
    if (this.hasAttribute("data-tb-id") && p) {
      let x = 0;
      for (const sib of p.children) {
        if (sib === this) break;
        if (sib.hasAttribute("data-tb-id")) x += width(sib);
      }
      return new DOMRect(x, p.classList.contains("ob-toolbar") ? BAR_Y + 4 : 400, width(this), 40);
    }
    return new DOMRect(0, 0, 0, 0);
  });
});
afterEach(() => {
  act(() => setToolbarEditing(false));
  act(() => root.unmount());
  host.remove();
  editor.destroy();
  store.destroy();
  rectSpy.mockRestore();
  toolbarLayout.reset();
});

const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
const bar = () => host.querySelector<HTMLElement>(".ob-toolbar")!;
const item = (id: string) => host.querySelector<HTMLElement>(`[data-tb-id="${id}"]`)!;

function pointer(target: EventTarget, type: string, x: number, y: number, pointerType = "mouse") {
  const E = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  const ev = new E(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(ev, "pointerId", { value: 1 });
  Object.defineProperty(ev, "pointerType", { value: pointerType });
  act(() => {
    target.dispatchEvent(ev);
  });
}

/** Make the bar scroll: content wider than the box, with a settable scrollLeft. */
function scrollingBar() {
  barWidth = 300;
  let left = 0;
  Object.defineProperty(bar(), "scrollWidth", { configurable: true, value: 600 });
  Object.defineProperty(bar(), "clientWidth", { configurable: true, value: 300 });
  Object.defineProperty(bar(), "scrollLeft", { configurable: true, get: () => left, set: (v: number) => (left = v) });
}

function renderBar(editing = true) {
  act(() => root.render(<Toolbar editor={editor} />));
  if (editing) act(() => setToolbarEditing(true));
}

describe("Toolbar drag", () => {
  it("others make room by the dragged item's own width, not the first item's", async () => {
    renderBar();
    // geo (60 wide, centre 190) dragged left past text (centre 140).
    pointer(item("geo"), "pointerdown", 190, 520);
    pointer(window, "pointermove", 120, 520);
    await frame();
    expect(item("text").style.transform).toBe("translateX(60px)");
    expect(item("sticky").style.transform).toBe("");
    pointer(window, "pointerup", 120, 520);
    expect(toolbarLayout.get().order.indexOf("geo")).toBe(3);
  });

  it("an item dragged in from the tray pushes the separator and ⋯ along too", async () => {
    toolbarLayout.update((l) => hideItem(l, "comment"));
    renderBar();
    const tail = [...bar().querySelectorAll<HTMLElement>("[data-tb-flip]")];
    expect(tail).toHaveLength(2);
    pointer(item("comment"), "pointerdown", 20, 420);
    pointer(window, "pointermove", 70, 520);
    await frame();
    for (const el of tail) expect(el.style.transform).toBe("translateX(40px)");
    pointer(window, "pointerup", 70, 520);
    expect(toolbarLayout.get().hidden).not.toContain("comment");
    for (const el of tail) expect(el.style.transform).toBe("");
  });

  it("touch: a sideways swipe on a scrolling bar scrolls it instead of dragging", async () => {
    renderBar();
    scrollingBar();
    pointer(item("hand"), "pointerdown", 60, 520, "touch");
    pointer(window, "pointermove", 80, 522, "touch");
    await frame();
    expect(host.querySelector(".is-dragging, .is-ghosted, .ob-tb-ghost")).toBeNull();
    pointer(window, "pointerup", 80, 522, "touch");
    expect(toolbarLayout.get()).toEqual({ order: toolbarLayout.get().order, hidden: [] });
  });

  it("a lifted item on a scrolling bar is drawn as a copy outside the bar, then hides on drop above", async () => {
    renderBar();
    scrollingBar();
    pointer(item("hand"), "pointerdown", 60, 520, "touch");
    pointer(window, "pointermove", 62, 470, "touch");
    await frame();
    const ghost = host.querySelector<HTMLElement>(".ob-tb-ghost")!;
    expect(ghost).not.toBeNull();
    expect(bar().contains(ghost)).toBe(false);
    expect(ghost.hasAttribute("data-tb-id")).toBe(false);
    expect(item("hand").classList.contains("is-ghosted")).toBe(true);
    expect(ghost.style.transform).toContain("translate(");
    pointer(window, "pointerup", 62, 440, "touch");
    expect(host.querySelector(".ob-tb-ghost")).toBeNull();
    expect(toolbarLayout.get().hidden).toEqual(["hand"]);
  });

  it("auto-scrolls a scrolling bar while dragging near its edge, and drops by the scrolled slots", async () => {
    renderBar();
    scrollingBar();
    pointer(item("sticky"), "pointerdown", 100, 520);
    pointer(window, "pointermove", 295, 520);
    await frame();
    await frame();
    expect(bar().scrollLeft).toBeGreaterThan(0);
    pointer(window, "pointerup", 295, 520);
    const scrolled = bar().scrollLeft; // the drop paints once more, which may scroll a step further
    // Drop point in bar content = 295 + scrolled, past more items than without the scroll.
    const without = [20, 60, 140, 190, 240, 280, 320, 360, 400, 440, 480].filter((m) => m < 295).length;
    const withScroll = [20, 60, 140, 190, 240, 280, 320, 360, 400, 440, 480].filter((m) => m < 295 + scrolled).length;
    expect(withScroll).toBeGreaterThan(without);
    expect(toolbarLayout.get().order.indexOf("sticky")).toBe(withScroll);
  });
});

describe("Toolbar edit mode keys", () => {
  it("Escape leaves edit mode without reaching the board's Escape handlers", () => {
    renderBar();
    const other = vi.fn();
    window.addEventListener("keydown", other);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    window.removeEventListener("keydown", other);
    expect(other).not.toHaveBeenCalled();
    expect(bar().classList.contains("is-editing")).toBe(false);
  });
});

describe("Toolbar item menu", () => {
  const openMenu = (id: string) =>
    act(() => {
      item(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 510 }));
    });
  const menuButton = (label: string) =>
    [...host.querySelectorAll<HTMLButtonElement>(".ob-tb-menu button")].find((b) => b.textContent?.includes(label))!;

  it("'Hide from toolbar' hides the item and returns focus to the next toolbar item", async () => {
    renderBar(false);
    openMenu("hand");
    act(() => menuButton("Hide from toolbar").click());
    await frame();
    expect(toolbarLayout.get().hidden).toEqual(["hand"]);
    expect(document.activeElement).toBe(item("sticky").querySelector("button"));
  });

  it("keeps the menu on screen for items at the edge of a narrow screen", () => {
    const vw = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    try {
      renderBar(false);
      openMenu("shapes"); // centre at 480, past the screen
      expect(host.querySelector<HTMLElement>(".ob-tb-menu-anchor")!.style.left).toBe("202px");
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: vw });
    }
  });
});

describe("Main menu 'Reset toolbar'", () => {
  it("follows the layout while the menu is open", () => {
    const noop = () => {};
    const actions: MenuActions = {
      newBoard: noop, duplicateBoard: noop, openFile: noop, saveFile: noop, exportPng: noop, exportSvg: noop,
      showShortcuts: noop, showDefaultStyles: noop, showHistory: noop, nameVersion: noop, showCommandBar: noop, startTutorial: noop,
    };
    act(() => root.render(<MainMenu editor={editor} actions={actions} />));
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Main menu"]')!.click());
    const find = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes(label));
    act(() => find("Settings")!.click());
    expect(find("Reset toolbar")!.disabled).toBe(true);
    act(() => toolbarLayout.update((l) => hideItem(l, "hand")));
    expect(find("Reset toolbar")!.disabled).toBe(false);
  });
});
