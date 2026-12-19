import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardStore } from "../../store";
import { Editor } from "../../engine/editor";
import { CommandBar } from "./CommandBar";
import { CommandBarHost } from "./CommandBarHost";
import { RECENT_KEY } from "./recent";
import { describeCommands } from "@open-board/schema/commands";
import { ShortcutsPanel } from "../Shortcuts";
import { shortcutSections } from "../shortcutSections";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

let root: Root;
let host: HTMLDivElement;
let editor: Editor;

beforeEach(() => {
  const el = document.createElement("div");
  document.body.appendChild(el);
  editor = new Editor(new BoardStore("test-board", { persist: false }), el);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  editor.destroy();
  editor.store.destroy();
});

const input = () => host.querySelector<HTMLInputElement>("input[role=combobox]")!;

function typeLine(text: string) {
  const el = input();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, text);
    el.setSelectionRange(text.length, text.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const press = (key: string) => act(() => {
  input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
});

function mount(onClose = vi.fn()) {
  act(() => root.render(<CommandBar editor={editor} anchor={{ x: 0, y: 0 }} onClose={onClose} />));
  return onClose;
}

describe("CommandBar", () => {
  it("input has combobox ARIA wiring and aria-activedescendant follows the active row", () => {
    mount();
    const el = input();
    expect(el.getAttribute("aria-autocomplete")).toBe("list");
    expect(el.getAttribute("aria-expanded")).toBe("true");
    const list = document.getElementById(el.getAttribute("aria-controls")!)!;
    expect(list.getAttribute("role")).toBe("listbox");
    expect(document.getElementById(el.getAttribute("aria-describedby")!)!.getAttribute("aria-live")).toBe("polite");
    const first = el.getAttribute("aria-activedescendant")!;
    expect(document.getElementById(first)!.getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    const second = input().getAttribute("aria-activedescendant")!;
    expect(second).not.toBe(first);
    expect(document.getElementById(second)!.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(input());
  });

  it("errors render in the live region with the parameter name", () => {
    mount();
    typeLine("#grid 3, 99");
    const live = document.getElementById(input().getAttribute("aria-describedby")!)!;
    expect(live.textContent).toContain("cols: expected a number from 1 to 20, got '99'");
    expect(input().getAttribute("aria-invalid")).toBe("true");
  });

  it("running a valid command creates shapes, closes, and refocuses the canvas", () => {
    const focus = vi.spyOn(editor, "focus");
    act(() => root.render(<Wrapper />));
    function Wrapper() {
      return <CommandBarHost editor={editor} />;
    }
    act(() => {
      editor.keymap.run("create.command");
    });
    expect(input()).toBeTruthy();
    typeLine("#kanban A, B");
    press("Enter");
    expect(editor.store.shapes().filter((s) => s.type === "frame")).toHaveLength(3);
    expect(host.querySelector("input")).toBeNull();
    expect(focus).toHaveBeenCalled();
    expect(editor.commandGhost).toBeNull();
  });

  it("shows the ghost while the line is valid", () => {
    mount();
    typeLine("#grid 2, 2");
    expect(editor.commandGhost).not.toBeNull();
    typeLine("#grid 2, 99");
    expect(editor.commandGhost).toBeNull();
  });

  it("handled keys do not reach window keydown listeners", () => {
    const onClose = mount();
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    try {
      typeLine("#t");
      press("ArrowDown");
      press("Tab");
      press("Escape");
      press("Enter");
      expect(seen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", seen);
    }
    void onClose;
  });

  it("recent commands are stored after a run", () => {
    const onClose = mount();
    typeLine("#timeline");
    press("Enter");
    expect(onClose).toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(RECENT_KEY)!)).toEqual(["timeline"]);
  });

  it("persistRecent={false} (tutorial practice board) leaves recents alone", () => {
    localStorage.removeItem(RECENT_KEY);
    const onClose = vi.fn();
    act(() => root.render(<CommandBar editor={editor} anchor={{ x: 0, y: 0 }} onClose={onClose} persistRecent={false} />));
    typeLine("#timeline");
    press("Enter");
    expect(onClose).toHaveBeenCalled();
    expect(localStorage.getItem(RECENT_KEY)).toBeNull();
  });

  it("a failed run shows the message and stays open", () => {
    Object.defineProperty(editor.store, "size", { configurable: true, get: () => 1e9 });
    const onClose = mount();
    typeLine("#grid");
    press("Enter");
    expect(onClose).not.toHaveBeenCalled();
    expect(host.textContent).toContain("This board is full");
  });
});

describe("CommandBarHost", () => {
  it("adds the Text command list section to the shortcuts panel while mounted", () => {
    // The host mounts with the board; the panel opens later.
    act(() => root.render(<CommandBarHost editor={editor} />));
    act(() => root.render(<><CommandBarHost editor={editor} /><ShortcutsPanel editor={editor} onClose={vi.fn()} /></>));
    const section = host.querySelector<HTMLElement>('section[data-group="text-commands"]')!;
    expect(section).not.toBeNull();
    expect(section.querySelector("h3")!.textContent).toBe("Text command list");
    const keys = [...section.querySelectorAll(".ob-kb-row kbd")].map((k) => k.textContent);
    expect(keys).toEqual(describeCommands().map((c) => c.usage));
    act(() => root.render(<></>));
    expect(shortcutSections().some((s) => s.id === "text-commands")).toBe(false);
  });

  it("shows the Text command list in a shortcuts panel that was already open when the host mounted", () => {
    // Panel first in the tree: it renders before the host's effect registers the section.
    act(() => root.render(<><ShortcutsPanel editor={editor} onClose={vi.fn()} /><CommandBarHost editor={editor} /></>));
    expect(host.querySelector('section[data-group="text-commands"]')).not.toBeNull();
    act(() => root.render(<ShortcutsPanel editor={editor} onClose={vi.fn()} />));
    expect(host.querySelector('section[data-group="text-commands"]')).toBeNull();
    act(() => root.render(<></>));
  });
});
