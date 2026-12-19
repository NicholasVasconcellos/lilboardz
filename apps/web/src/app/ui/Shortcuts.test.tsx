import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { getBinding, listShortcuts } from "@open-board/schema/keymap";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { setPlatformForTests } from "../engine/platform";
import { ShortcutsPanel, useShortcutsPanel, type ShortcutsPanelState } from "./Shortcuts";
import { registerShortcutSection } from "./shortcutSections";
import { keyOverridesStore } from "../prefs/keyOverrides";
import { kbd } from "../engine/keymap";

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
  keyOverridesStore.resetAll();
  setPlatformForTests(null);
});

function render(onClose = vi.fn(), focusGroup?: "Arrange", customize?: boolean) {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<ShortcutsPanel editor={ed} onClose={onClose} focusGroup={focusGroup} customize={customize} />));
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

  it("press-a-key shows the combined row for hidden per-direction keys", () => {
    setPlatformForTests("other");
    const { host } = render();
    act(() => btn(host, "Press a key").click());
    const press = (init: KeyboardEventInit) => act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }));
    });
    const has = (label: string) => [...rows(host)].some((r) => r.querySelector("dt")!.textContent!.startsWith(label));
    press({ key: "ArrowLeft", code: "ArrowLeft" });
    expect(has(getBinding("edit.nudge").label)).toBe(true);
    press({ key: "ArrowRight", code: "ArrowRight", altKey: true });
    expect(has(getBinding("build.next").label)).toBe(true);
    press({ key: "ArrowUp", code: "ArrowUp", altKey: true, shiftKey: true });
    expect(has(getBinding("build.branch").label)).toBe(true);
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

describe("ShortcutsPanel customize mode", () => {
  const press = (init: KeyboardEventInit) =>
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
    });
  const row = (host: HTMLElement, label: string) =>
    [...rows(host)].find((r) => r.querySelector("dt")!.firstChild!.textContent === label)!;
  const changeBtn = (r: Element) => r.querySelector<HTMLButtonElement>(".ob-kb-change")!;
  const live = (r: Element) => r.querySelector('.ob-sr-only[aria-live="assertive"]')!.textContent;

  it("opens in customize mode with change buttons, Fixed rows and no press-a-key or print", () => {
    setPlatformForTests("other");
    const { host } = render(vi.fn(), undefined, true);
    expect(changeBtn(row(host, "Hand (pan)")).getAttribute("aria-label")).toBe("Change shortcut for Hand (pan), now H");
    expect(row(host, getBinding("edit.escape").label).textContent).toContain("Fixed");
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Press a key" || b.textContent === "Print")).toBe(false);
    expect(btn(host, "Mac").disabled).toBe(true);
    expect(btn(host, "Reset all").disabled).toBe(true);
  });

  it("the Customize toggle switches modes", () => {
    const { host } = render();
    expect(host.querySelector(".ob-kb-change")).toBeNull();
    act(() => btn(host, "Customize").click());
    expect(host.querySelector(".ob-kb-change")).not.toBeNull();
  });

  it("records a new key without running anything", () => {
    setPlatformForTests("other");
    const { host, ed } = render(vi.fn(), undefined, true);
    ed.setTool("select");
    act(() => changeBtn(row(host, "Hand (pan)")).click());
    expect(row(host, "Hand (pan)").textContent).toContain("Press a key combo");
    press({ key: "Shift", code: "ShiftLeft", shiftKey: true }); // lone modifier: keep waiting
    press({ key: "k", code: "KeyK" });
    expect(ed.tool).toBe("select");
    expect(kbd("tool.hand")).toBe("K");
    expect(live(row(host, "Hand (pan)"))).toBe("Hand (pan) is now K.");
    expect(host.textContent).toContain("1 changed");
    expect(row(host, "Hand (pan)").textContent).toContain("changed");
  });

  it("Esc cancels recording", () => {
    setPlatformForTests("other");
    const { host } = render(vi.fn(), undefined, true);
    act(() => changeBtn(row(host, "Hand (pan)")).click());
    press({ key: "Escape", code: "Escape" });
    expect(kbd("tool.hand")).toBe("H");
    expect(live(row(host, "Hand (pan)"))).toBe("Change cancelled.");
  });

  it("refuses reserved and modifier-less keys for app shortcuts", () => {
    setPlatformForTests("other");
    const { host } = render(vi.fn(), undefined, true);
    act(() => changeBtn(row(host, "Save to file")).click());
    press({ key: "w", code: "KeyW", ctrlKey: true });
    expect(row(host, "Save to file").textContent).toContain("The browser uses Ctrl+W.");
    press({ key: "j", code: "KeyJ" });
    expect(row(host, "Save to file").textContent).toContain("needs Ctrl");
    expect(kbd("file.save")).toBe("Ctrl+S");
  });

  it("a taken key asks to Replace, and Replace moves it", () => {
    setPlatformForTests("other");
    const { host } = render(vi.fn(), undefined, true);
    act(() => changeBtn(row(host, "Hand (pan)")).click());
    press({ key: "d", code: "KeyD", ctrlKey: true });
    expect(row(host, "Hand (pan)").textContent).toContain("Ctrl+D is used by Duplicate.");
    expect(kbd("tool.hand")).toBe("H");
    act(() => btn(host, "Replace").click());
    expect(kbd("tool.hand")).toBe("Ctrl+D");
    expect(kbd("edit.duplicate")).toBeUndefined();
    expect(row(host, "Duplicate").textContent).toContain("Not set");
    expect(live(row(host, "Hand (pan)"))).toBe("Hand (pan) is now Ctrl+D. Duplicate has no shortcut.");
  });

  it("Cancel on a clash changes nothing", () => {
    setPlatformForTests("other");
    const { host } = render(vi.fn(), undefined, true);
    act(() => changeBtn(row(host, "Hand (pan)")).click());
    press({ key: "d", code: "KeyD", ctrlKey: true });
    act(() => btn(host, "Cancel").click());
    expect(kbd("tool.hand")).toBe("H");
    expect(kbd("edit.duplicate")).toBe("Ctrl+D");
  });

  it("Esc on a clash cancels and keeps the panel open", () => {
    setPlatformForTests("other");
    const { host, onClose } = render(vi.fn(), undefined, true);
    act(() => changeBtn(row(host, "Hand (pan)")).click());
    press({ key: "d", code: "KeyD", ctrlKey: true });
    act(() => {
      btn(host, "Replace").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(live(row(host, "Hand (pan)"))).toBe("Change cancelled.");
    expect(kbd("tool.hand")).toBe("H");
  });

  it("reset one row and reset all with an inline confirm", () => {
    setPlatformForTests("other");
    keyOverridesStore.rebind("tool.hand", "k");
    keyOverridesStore.rebind("tool.pen", "j");
    const { host } = render(vi.fn(), undefined, true);
    expect(host.textContent).toContain("2 changed");
    act(() => row(host, "Hand (pan)").querySelector<HTMLButtonElement>('[aria-label^="Reset Hand"]')!.click());
    expect(kbd("tool.hand")).toBe("H");
    act(() => btn(host, "Reset all").click());
    expect(host.textContent).toContain("Reset 1 shortcut to the defaults?");
    act(() => btn(host, "Reset").click());
    expect(keyOverridesStore.count()).toBe(0);
  });

  it("search matches custom keys", () => {
    setPlatformForTests("other");
    keyOverridesStore.rebind("tool.hand", "mod+shift+k");
    const { host } = render();
    type(search(host), "ctrl shift k");
    expect([...rows(host)].map((r) => r.querySelector("dt")!.textContent)).toContain("Hand (pan)");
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
