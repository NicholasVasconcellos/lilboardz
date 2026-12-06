import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { mainMenuItems, type MenuActions } from "./TopBar";
import { prefs } from "../prefs/prefs";
import type { MenuItem } from "./MenuList";
import { flush } from "../tutorial/testkit";
import { IntroDialog } from "./IntroDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => grad) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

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

const noop = () => {};
const actions = (startTutorial = vi.fn()): MenuActions => ({
  newBoard: noop, duplicateBoard: noop, openFile: noop, saveFile: noop, exportPng: noop, exportSvg: noop,
  showShortcuts: noop, showDefaultStyles: noop, showHistory: noop, nameVersion: noop, showCommandBar: noop, startTutorial,
});

describe("tutorial entry points", () => {
  it("main menu has Help → Tutorial", () => {
    const store = new BoardStore("t", { persist: false });
    const el = document.createElement("div");
    const ed = new Editor(store, el);
    const startTutorial = vi.fn();
    const items = mainMenuItems({
      editor: ed, actions: actions(startTutorial), p: prefs.get(), detected: "mouse", selectionCount: 0, canUndo: false, canRedo: false,
      fullscreen: false, toggleFullscreen: noop, canFullscreen: false,
    });
    const help = items.find((i): i is Extract<MenuItem, { kind: "sub" }> => i.kind === "sub" && i.label === "Help")!;
    expect(help).toBeDefined();
    const tut = help.items.find((i) => i.kind === "action" && i.label === "Tutorial") as Extract<MenuItem, { kind: "action" }>;
    tut.onSelect();
    expect(startTutorial).toHaveBeenCalled();
    // Help sits before About; Accessibility keeps its shortcuts entry.
    const labels = items.map((i) => ("label" in i ? i.label : "-"));
    expect(labels.indexOf("Help")).toBeLessThan(labels.indexOf("About"));
    ed.destroy();
    store.destroy();
  });

  it("EmptyState shows Learn the basics", async () => {
    const { EmptyState } = await import("./App");
    const store = new BoardStore("t2", { persist: false });
    const el = document.createElement("div");
    const ed = new Editor(store, el);
    ed.setTool("select");
    await store.whenLoaded;
    await flush();
    const onLearn = vi.fn();
    await act(async () => root.render(<EmptyState editor={ed} onOpen={noop} onLearn={onLearn} />));
    const btn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Learn the basics")!;
    expect(btn).toBeDefined();
    btn.click();
    expect(onLearn).toHaveBeenCalled();
    ed.destroy();
    store.destroy();
  });

  it("the intro popup offers the tutorial and closes", async () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    const onTour = vi.fn();
    await act(async () => root.render(<IntroDialog storage={storage} onTour={onTour} />));
    const btn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Take the tutorial")!;
    await act(async () => btn.click());
    expect(onTour).toHaveBeenCalled();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("with ?tour= the board route does not create a board id", async () => {
    const themePrefs = await import("./themePrefs");
    const fresh = vi.spyOn(themePrefs, "markFreshBoard");
    history.replaceState(null, "", "/app/?tour=menu");
    const { App } = await import("./App");
    await act(async () => root.render(<App />));
    await vi.waitFor(async () => {
      await act(async () => {
        await flush();
      });
      expect(host.querySelector(".ob-tour-picker")).not.toBeNull();
    }, { timeout: 5000 });
    expect(location.hash).toBe("");
    expect(fresh).not.toHaveBeenCalled();
    expect(host.querySelector(".ob-tour-picker")).not.toBeNull();
    history.replaceState(null, "", "/");
  });
});
