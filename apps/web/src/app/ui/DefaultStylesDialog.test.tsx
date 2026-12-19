import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BoardStore } from "../store";
import { StyleDefaultsStore } from "../prefs/styleDefaults";
import type { Editor, UiState } from "../engine/editor";
import { DefaultStylesDialog } from "./DefaultStylesDialog";
import { CommonSection } from "./contextbar/sections/CommonSection";
import { PopoverContext } from "./contextbar/parts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** Just enough of the editor for the dialog: stores and a static UI state. */
function fakeEditor() {
  const store = new BoardStore("dlg-test", { persist: false });
  const styleDefaults = new StyleDefaultsStore(null);
  const ui = { themeId: "classic" } as UiState;
  return { store, styleDefaults, getUi: () => ui, subscribeUi: () => () => {} } as unknown as Editor & { store: BoardStore; styleDefaults: StyleDefaultsStore };
}

const button = (label: string) => {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent === label || x.getAttribute("aria-label") === label);
  if (!b) throw new Error(`no button ${label}`);
  return b;
};
const click = (label: string) => act(() => button(label).click());

describe("DefaultStylesDialog", () => {
  it("writes the device defaults by default", () => {
    const ed = fakeEditor();
    act(() => root.render(<DefaultStylesDialog editor={ed} onClose={() => {}} />));
    click("Pink");
    expect(ed.styleDefaults.get()).toEqual({ sticky: { color: "pink" } });
    expect(ed.store.getStyleDefaults()).toEqual({});
    expect(button("Pink").getAttribute("aria-pressed")).toBe("true");
  });

  it("writes the board defaults in board scope, per type", () => {
    const ed = fakeEditor();
    act(() => root.render(<DefaultStylesDialog editor={ed} onClose={() => {}} />));
    click("This board");
    click("Arrow");
    click("Elbow");
    expect(ed.store.getStyleDefaults()).toEqual({ arrow: { kind: "elbow" } });
    expect(ed.styleDefaults.get()).toEqual({});
  });

  it("a border color on a no-border theme turns the border back on", () => {
    const ed = fakeEditor();
    (ed.getUi() as { themeId: string }).themeId = "3d";
    act(() => root.render(<DefaultStylesDialog editor={ed} onClose={() => {}} />));
    click("Shape");
    const reds = [...host.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label") === "Red" || b.title === "Red");
    act(() => reds[reds.length - 1]!.click());
    expect(ed.styleDefaults.get()).toEqual({ geo: { color: "red", strokeWidth: 2 } });
  });

  it("shows the saved size of a default pack shape kind that isn't loaded", () => {
    const ed = fakeEditor();
    ed.store.setStyleDefaults({ geo: { geo: "mypack/thing", w: 300, h: 50 } });
    act(() => root.render(<DefaultStylesDialog editor={ed} onClose={() => {}} />));
    click("This board");
    click("Shape");
    const width = host.querySelector<HTMLInputElement>('[aria-label="Width"] input');
    expect(width?.value).toBe("300");
  });

  it("resets the chosen scope only", () => {
    const ed = fakeEditor();
    ed.styleDefaults.set({ draw: { color: "red" } });
    ed.store.setStyleDefaults({ draw: { color: "blue" } });
    act(() => root.render(<DefaultStylesDialog editor={ed} onClose={() => {}} />));
    click("Clear my defaults");
    expect(ed.styleDefaults.get()).toEqual({});
    expect(ed.store.getStyleDefaults()).toEqual({ draw: { color: "blue" } });
    click("This board");
    click("Reset to theme");
    expect(ed.store.getStyleDefaults()).toEqual({});
    expect(button("Reset to theme").disabled).toBe(true);
  });

  it("Escape closes", () => {
    const ed = fakeEditor();
    let closed = 0;
    act(() => root.render(<DefaultStylesDialog editor={ed} onClose={() => closed++} />));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(closed).toBe(1);
  });
});

describe("More menu: set as default", () => {
  function renderMore(canSet: boolean) {
    const calls: string[] = [];
    const editor = {
      selection: new Set(["shape:x"]),
      canSetDefault: () => canSet,
      setSelectionAsDefault: (s: string) => { calls.push(s); return true; },
      selectedShapes: () => [],
      getUi: () => ({ canPlayFlow: false }),
    } as unknown as Editor;
    const sel = { types: ["sticky"], locked: false } as never;
    act(() => root.render(
      <PopoverContext.Provider value={{ open: "more", setOpen: () => {} }}>
        <CommonSection editor={editor} sel={sel} />
      </PopoverContext.Provider>,
    ));
    return calls;
  }

  it("offers both items when the selection has a style", () => {
    const calls = renderMore(true);
    click("Set as default style");
    click("Set as board default");
    expect(calls).toEqual(["device", "board"]);
  });

  it("hides them otherwise", () => {
    renderMore(false);
    expect(host.textContent).not.toContain("Set as default style");
  });
});
