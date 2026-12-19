import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../../store";
import { Editor } from "../../engine/editor";
import { PopoverContext } from "./parts";
import { ArrangeMenu } from "./sections/ArrangeSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

let host: HTMLDivElement;
let root: Root;
let ed: Editor;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const el = document.createElement("div");
  document.body.append(el);
  ed = new Editor(new BoardStore("test-board", { persist: false }), el);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  ed.destroy();
  ed.store.destroy();
});

const sticky = (n: number, x: number, y: number): ShapeOf<"sticky"> => ({
  id: `shape:stick${n}00`, type: "sticky", parentId: "page:main", index: `a${n}`, x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 100, color: "yellow", size: "m", align: "middle", text: "" },
});

function render() {
  const setOpen = vi.fn();
  act(() => root.render(
    <PopoverContext.Provider value={{ open: "arrange", setOpen }}>
      <ArrangeMenu editor={ed} />
    </PopoverContext.Provider>,
  ));
  return { setOpen };
}
const item = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((b) => b.textContent?.includes(label) || b.getAttribute("aria-label") === label)!;

describe("ArrangeMenu", () => {
  it("shows align, distribute, tidy and auto-layout entries", () => {
    ed.store.put([sticky(1, 0, 0), sticky(2, 300, 50)]);
    ed.setSelection(["shape:stick100", "shape:stick200"]);
    render();
    for (const l of ["Align left", "Align center", "Align right", "Align top", "Align middle", "Align bottom",
      "Distribute horizontally", "Distribute vertically", "Tidy up", "Auto-layout right", "Auto-layout down"]) {
      expect(item(l), l).toBeTruthy();
    }
    expect(host.querySelector("[role=menu]")?.getAttribute("aria-label")).toBe("Arrange");
  });

  it("distribute is disabled with 2 units", () => {
    ed.store.put([sticky(1, 0, 0), sticky(2, 300, 50)]);
    ed.setSelection(["shape:stick100", "shape:stick200"]);
    render();
    expect(item("Distribute horizontally").disabled).toBe(true);
    expect(item("Align left").disabled).toBe(false);
  });

  it("auto-layout is disabled without joining arrows", () => {
    ed.store.put([sticky(1, 0, 0), sticky(2, 300, 50)]);
    ed.setSelection(["shape:stick100", "shape:stick200"]);
    render();
    expect(item("Auto-layout right").disabled).toBe(true);
    expect(item("Auto-layout down").disabled).toBe(true);
    expect(item("Tidy up").disabled).toBe(false);
  });

  it("choosing Tidy up runs the command and closes the popover", () => {
    ed.store.put([sticky(1, 0, 0), sticky(2, 300, 20)]);
    ed.setSelection(["shape:stick100", "shape:stick200"]);
    const { setOpen } = render();
    act(() => item("Tidy up").click());
    expect(ed.store.getShape("shape:stick200")!.y).toBe(0);
    expect(setOpen).toHaveBeenCalledWith(null);
  });
});
