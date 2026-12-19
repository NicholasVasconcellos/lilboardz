import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../../store";
import { Editor } from "../../engine/editor";
import * as cmd from "../../engine/commands";
import { ConnectSection } from "./sections/ConnectSection";
import type { SectionProps } from "./ContextBar";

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
const editors: Editor[] = [];
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const e of editors.splice(0)) {
    e.destroy();
    e.store.destroy();
  }
});

const id = (n: number) => `shape:geo${String(n).padStart(5, "0")}`;
const geo = (n: number, x: number): ShapeOf<"geo"> => ({
  id: id(n), type: "geo", parentId: "page:main", index: `a${n}`, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 100, geo: "rectangle", color: "black", fill: "white", dash: "solid", size: "m", align: "middle", text: "" },
});

function mk(n: number) {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  editors.push(ed);
  ed.setTool("select");
  ed.store.put(Array.from({ length: n }, (_, i) => geo(i + 1, i * 300)));
  return ed;
}

const render = (editor: Editor) =>
  act(() => root.render(<ConnectSection editor={editor} sel={{} as SectionProps["sel"]} />));
const labels = () => [...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? "");

describe("ConnectSection", () => {
  it("shows Connect and Group for two shapes", () => {
    const ed = mk(2);
    ed.setSelection([id(1), id(2)]);
    render(ed);
    expect(labels()).toEqual(["Connect · L", expect.stringMatching(/^Group · /)]);
  });

  it('label reads "Connect in order" for three', () => {
    const ed = mk(3);
    ed.setSelection([id(1), id(2), id(3)]);
    render(ed);
    expect(labels()[0]).toBe("Connect in order · L");
  });

  it("shows Ungroup instead of Group when the selection is one group", () => {
    const ed = mk(2);
    ed.setSelection([id(1), id(2)]);
    cmd.group(ed);
    render(ed);
    expect(labels()).toEqual(["Connect · L", expect.stringMatching(/^Ungroup · /)]);
  });

  it("hides Connect when only arrows plus one shape are selected; still shows Group", () => {
    const ed = mk(2);
    ed.setSelection([id(1), id(2)]);
    const [arrow] = cmd.connectShapes(ed);
    ed.setSelection([arrow!, id(1)]);
    render(ed);
    expect(labels()).toEqual([expect.stringMatching(/^Group · /)]);
  });

  it("clicking Connect creates an arrow", () => {
    const ed = mk(2);
    ed.setSelection([id(1), id(2)]);
    render(ed);
    act(() => host.querySelector("button")!.click());
    expect(ed.store.shapes().filter((s) => s.type === "arrow")).toHaveLength(1);
  });
});
