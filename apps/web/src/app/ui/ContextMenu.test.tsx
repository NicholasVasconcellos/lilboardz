import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { setPlatformForTests } from "../engine/platform";
import { ContextMenu, selectMenu } from "./ContextMenu";

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
  setPlatformForTests(null);
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  cleanup.push(() => {
    ed.destroy();
    store.destroy();
  });
  return ed;
}

const shape = (n: number, type: "sticky" | "frame" = "sticky") => ({
  id: `shape:menu${String(n).padStart(4, "0")}`, type, parentId: "page:main", index: `a${n}`, x: n * 200, y: 0,
  rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: type === "frame"
    ? { w: 100, h: 100, name: "F" }
    : { w: 100, h: 100, color: "yellow", size: "m", align: "middle", text: "" },
}) as ShapeOf<"sticky">;

/** Open the menu as a right-click would (on the shape, or on empty canvas). */
function editorMenu(ed: Editor, onShape: boolean) {
  const req = { client: { x: 50, y: 50 }, page: { x: 0, y: 0 }, targetId: onShape ? shape(1).id : null };
  for (const l of (ed as unknown as { contextMenuListeners: Set<(r: typeof req) => void> }).contextMenuListeners) l(req);
}

describe("Select submenu", () => {
  it("lists Same type, Frame contents (disabled without a frame), Connected, Downstream, Invert, Select all", () => {
    const ed = mk();
    ed.store.put([shape(1), shape(2, "frame")]);
    ed.setSelection([shape(1).id]);
    const m = selectMenu(ed);
    const rows = m.submenu!.filter((e) => e !== "sep") as Array<{ label: string; disabled?: boolean; action?: string }>;
    expect(rows.map((r) => r.label)).toEqual(["Same type", "Frame contents", "Connected", "Downstream", "Invert", "Select all"]);
    expect(rows[1]!.disabled).toBe(true);
    expect(rows[0]!.action).toBe("select.sameType");
    expect(rows[2]!.disabled).toBe(true); // nothing connected
    expect(rows[4]!.action).toBe("select.invert");
    ed.setSelection([shape(2).id]);
    expect((selectMenu(ed).submenu![1] as { disabled?: boolean }).disabled).toBe(false);
  });

  it("a Mac ctrl pointerdown right after opening does not close the menu", async () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.store.put([shape(1)]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    let root!: Root;
    await act(async () => {
      root = createRoot(host);
      root.render(<ContextMenu editor={ed} actions={{ exportCsv: () => {} }} />);
    });
    cleanup.push(() => act(() => root.unmount()));
    // contextmenu first (some Mac browsers), then the Ctrl+click pointerdown.
    await act(async () => {
      ed.overlayCanvas.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 250, clientY: 50, ctrlKey: true }));
    });
    expect(host.querySelector("[role=menu]")).not.toBeNull();
    await act(async () => {
      const E = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
      document.body.dispatchEvent(new E("pointerdown", { bubbles: true, ctrlKey: true, button: 0 }));
    });
    expect(host.querySelector("[role=menu]")).not.toBeNull();
    // A plain click elsewhere still closes it.
    await act(async () => {
      const E = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
      document.body.dispatchEvent(new E("pointerdown", { bubbles: true, button: 0 }));
    });
    expect(host.querySelector("[role=menu]")).toBeNull();
  });

  it("templates: false hides Save as template and Insert template (practice board)", async () => {
    const ed = mk();
    ed.store.put([shape(1)]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    let root!: Root;
    const render = (templates?: boolean) => act(async () => {
      root.render(<ContextMenu editor={ed} actions={{ exportCsv: () => {}, templates }} />);
    });
    await act(async () => {
      root = createRoot(host);
    });
    cleanup.push(() => act(() => root.unmount()));
    const labels = () => [...host.querySelectorAll("[role=menu] [role=menuitem]")].map((b) => b.textContent ?? "");
    const open = async (selected: boolean) => {
      await act(async () => {
        ed.setSelection(selected ? [shape(1).id] : []);
        editorMenu(ed, selected);
      });
    };
    for (const templates of [undefined, false]) {
      await render(templates);
      await open(true);
      expect(labels().some((l) => l.includes("Export to CSV"))).toBe(true);
      expect(labels().some((l) => l.includes("Save as template"))).toBe(templates !== false);
      await act(async () => {
        document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
      });
      await open(false);
      expect(labels().some((l) => l.includes("Zoom to fit"))).toBe(true);
      expect(labels().some((l) => l.includes("Insert template"))).toBe(templates !== false);
      await act(async () => {
        document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
      });
    }
  });
});
