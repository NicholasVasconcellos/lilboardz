import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { listShortcuts } from "@open-board/schema/keymap";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { setPlatformForTests } from "../engine/platform";
import { ShortcutsPanel, useShortcutsPanel, type ShortcutsPanelState } from "./Shortcuts";
import { registerShortcutSection } from "./shortcutSections";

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

function render(onClose = vi.fn(), focusGroup?: "Arrange") {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<ShortcutsPanel editor={ed} onClose={onClose} focusGroup={focusGroup} />));
  cleanup.push(() => {
    act(() => root.unmount());
    host.remove();
    ed.destroy();
    store.destroy();
  });
  return { ed, host, onClose };
}

const rows = (host: HTMLElement) => host.querySelectorAll(".ob-kb-row");
const search = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[type="search"]')!;
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const btn = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;

describe("ShortcutsPanel", () => {
  it("renders one row per listed entry", () => {
    setPlatformForTests("other");
    const { host } = render();
    expect(rows(host).length).toBe(listShortcuts("other").length);
  });

  it("search filters rows and announces the count", () => {
    setPlatformForTests("other");
    const { host } = render();
    type(search(host), "ctrl g");
    const labels = [...rows(host)].map((r) => r.querySelector("dt")!.textContent);
    expect(labels).toContain("Group");
    expect(host.querySelector('.ob-sr-only[aria-live="polite"]')!.textContent).toMatch(new RegExp(`^${rows(host).length} shortcuts?$`));
    type(search(host), "zzzz nothing");
    expect(rows(host).length).toBe(0);
    expect(host.textContent).toContain("No shortcut matches");
  });

  it("platform switch changes key labels", () => {
    setPlatformForTests("other");
    const { host } = render();
    type(search(host), "undo");
    expect(rows(host)[0]!.querySelector("dd")!.textContent).toBe("CtrlZ");
    act(() => btn(host, "Mac").click());
    expect(rows(host)[0]!.querySelector("dd")!.textContent).toBe("⌘Z");
  });

  it("press-a-key shows the matching action and does not run it", () => {
    setPlatformForTests("other");
    const { host, ed } = render();
    ed.setTool("select");
    act(() => btn(host, "Press a key").click());
    expect(host.textContent).toContain("Press any key combo");
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "h", code: "KeyH", bubbles: true, cancelable: true }));
    });
    expect(ed.tool).toBe("select");
    expect(host.querySelector(".ob-kb-hint")!.textContent).toBe("H: Hand (pan)");
    expect([...rows(host)].map((r) => r.querySelector("dt")!.textContent)).toEqual(["Hand (pan)"]);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(host.querySelector(".ob-kb-hint")!.textContent).toBe("Ctrl+K isn't used.");
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    });
    expect(host.querySelector(".ob-kb-hint")).toBeNull();
  });

  it("Esc clears the search, then closes", () => {
    const { host, onClose } = render();
    type(search(host), "undo");
    const esc = () => act(() => {
      search(host).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    esc();
    expect(search(host).value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    esc();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("extra sections from registerShortcutSection are rendered", () => {
    const off = registerShortcutSection({ id: "test", title: "Text commands", rows: () => [{ label: "Swimlane", keys: "#swimlane" }] });
    cleanup.push(off);
    const { host } = render();
    expect(host.textContent).toContain("Text commands");
    expect(host.textContent).toContain("#swimlane");
  });

  it("hides press-a-key on touch-only (coarse pointer) devices", () => {
    const orig = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
    cleanup.push(() => { window.matchMedia = orig; });
    const { host } = render();
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Press a key")).toBe(false);
  });

  it("lists tidy and auto-layout in the Arrange group (from the keymap registry)", () => {
    setPlatformForTests("other");
    const { host } = render();
    const arrange = host.querySelector('[data-group="Arrange"]')!.textContent ?? "";
    expect(arrange).toContain("Tidy up into a grid");
    expect(arrange).toContain("Auto-layout right");
    expect(arrange).toContain("Auto-layout down");
  });

  it("is not modal: no aria-modal, no scrim", () => {
    const { host } = render();
    expect(host.querySelector("[aria-modal]")).toBeNull();
    expect(host.querySelector(".ob-scrim")).toBeNull();
    expect(host.querySelector("aside")!.getAttribute("aria-label")).toBe("Keyboard shortcuts");
  });

  it("focusGroup focuses that group's heading", () => {
    const { host } = render(vi.fn(), "Arrange");
    expect(document.activeElement).toBe(host.querySelector('[data-group="Arrange"] h3'));
  });
});

describe("useShortcutsPanel", () => {
  function mount() {
    const store = new BoardStore("test-board", { persist: false });
    const el = document.createElement("div");
    document.body.appendChild(el);
    const ed = new Editor(store, el);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const api: { state?: ShortcutsPanelState; set?: (n: ShortcutsPanelState) => void } = {};
    function Probe() {
      const [state, set] = useShortcutsPanel(ed);
      api.state = state;
      api.set = set;
      return null;
    }
    act(() => root.render(<Probe />));
    cleanup.push(() => {
      act(() => root.unmount());
      host.remove();
      ed.destroy();
      store.destroy();
    });
    return { ed, api };
  }

  it("opening shortcuts closes Updates, and opening Updates closes shortcuts", async () => {
    const { ed, api } = mount();
    await act(async () => ed.setUpdatesOpen(true));
    await act(async () => api.set!({}));
    expect(ed.getUi().updatesOpen).toBe(false);
    expect(api.state).toMatchObject({});
    expect(api.state && api.state.seq).toBe(1);
    await act(async () => ed.setUpdatesOpen(true));
    expect(api.state).toBe(false);
  });

  it("closing returns focus to the board", () => {
    const { ed, api } = mount();
    act(() => api.set!({ group: "Arrange" }));
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    act(() => api.set!(false));
    expect(document.activeElement).toBe(ed.overlayCanvas);
    input.remove();
  });
});
