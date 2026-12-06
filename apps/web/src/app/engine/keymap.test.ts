import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  KEYMAP,
  POINTER_MODS,
  allChordsOf,
  parseChord,
  scopesOf,
  type ActionId,
  type KeyBinding,
  type KeyPlatform,
} from "@open-board/schema/keymap";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "./editor";
import { isRebound, kbd, keyOverrideConflicts, keyOverrides, setKeyOverrides, withKey } from "./keymap";
import { setPlatformForTests } from "./platform";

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
  setKeyOverrides({});
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  editors.push(ed);
  return ed;
}

const sticky = (id: string, x = 0): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: `a${x}`, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "" },
});
const geo = (id: string, x = 0): ShapeOf<"geo"> => ({
  id, type: "geo", parentId: "page:main", index: `a${x}`, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 100, h: 100, geo: "rectangle", color: "black", fill: "none", dash: "solid", size: "m", align: "middle", text: "" },
});

const NAMED: Record<string, [string, string]> = {
  enter: ["Enter", "Enter"], escape: ["Escape", "Escape"], backspace: ["Backspace", "Backspace"], delete: ["Delete", "Delete"],
  tab: ["Tab", "Tab"], space: [" ", "Space"], left: ["ArrowLeft", "ArrowLeft"], right: ["ArrowRight", "ArrowRight"],
  up: ["ArrowUp", "ArrowUp"], down: ["ArrowDown", "ArrowDown"], pageup: ["PageUp", "PageUp"], pagedown: ["PageDown", "PageDown"],
  contextmenu: ["ContextMenu", "ContextMenu"], f1: ["F1", "F1"], f6: ["F6", "F6"], f10: ["F10", "F10"],
  "[": ["[", "BracketLeft"], "]": ["]", "BracketRight"], "=": ["=", "Equal"], "-": ["-", "Minus"], "/": ["/", "Slash"],
  "?": ["?", "Slash"], "#": ["#", "Digit3"], plus: ["+", "Equal"],
};

/** A KeyboardEvent that types this chord on this platform. */
function eventFor(chord: string, p: KeyPlatform, init: KeyboardEventInit = {}): KeyboardEvent {
  const c = parseChord(chord);
  const [key, code] = NAMED[c.key] ?? [c.key, /\d/.test(c.key) ? `Digit${c.key}` : `Key${c.key.toUpperCase()}`];
  return new KeyboardEvent("keydown", {
    key: c.shift && key.length === 1 ? key.toUpperCase() : key,
    code,
    ctrlKey: c.ctrl || (c.mod && p === "other"),
    metaKey: c.meta || (c.mod && p === "mac"),
    altKey: c.alt,
    shiftKey: c.shift || c.key === "?" || c.key === "plus",
    bubbles: true,
    cancelable: true,
    ...init,
  });
}

const MAP = KEYMAP as readonly KeyBinding[];
const engineIds = MAP.filter((b) => b.dispatch !== false && b.host !== "ui").map((b) => b.id);

describe("KeymapDispatcher", () => {
  it("every engine action has a handler", () => {
    const ed = mk();
    const missing = ed.keymap.unhandled();
    for (const id of missing) expect(MAP.find((b) => b.id === id)!.host, id).toBe("ui");
    for (const id of engineIds) expect(missing).not.toContain(id);
  });

  it("dispatch table: every chord and alias of every dispatched entry fires in each of its scopes on both platforms", () => {
    for (const p of ["mac", "other"] as const) {
      setPlatformForTests(p);
      const ed = mk();
      for (const b of MAP.filter((x) => x.dispatch !== false)) {
        for (const chord of allChordsOf(b, p)) {
          for (const scope of scopesOf(b)) {
            const spy = vi.fn();
            const off = ed.keymap.register(b.id as ActionId, spy);
            const e = eventFor(chord, p);
            let pop = () => {};
            if (scope !== "board" && scope !== "text" && scope !== "app") pop = ed.keymap.pushScope(scope);
            if (scope === "board") ed.keymap.dispatchBoard(e);
            else if (scope === "text") ed.keymap.dispatchText(e);
            else ed.keymap.dispatchCapture(e);
            pop();
            off();
            expect(spy, `${p} ${b.id} ${chord} ${scope}`).toHaveBeenCalledTimes(1);
            expect(e.defaultPrevented, `${p} ${b.id} ${chord} preventDefault`).toBe(b.preventDefault !== false);
          }
        }
      }
    }
  });

  it("handler returning false falls through without preventDefault", () => {
    const ed = mk();
    ed.keymap.register("edit.undo", () => false);
    const e = eventFor("mod+z", "other");
    setPlatformForTests("other");
    expect(ed.keymap.dispatchBoard(e)).toBe(false);
    expect(e.defaultPrevented).toBe(false);
  });

  it("repeat:false entries ignore e.repeat", () => {
    setPlatformForTests("other");
    const ed = mk();
    const spy = vi.fn();
    ed.keymap.register("arrange.group", spy);
    const e = eventFor("mod+g", "other", { repeat: true });
    ed.keymap.dispatchBoard(e);
    expect(spy).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
    // Repeating keys (undo) still repeat.
    const undo = vi.fn();
    ed.keymap.register("edit.undo", undo);
    ed.keymap.dispatchBoard(eventFor("mod+z", "other", { repeat: true }));
    expect(undo).toHaveBeenCalledOnce();
  });

  it("modal scope beats board: Escape runs present.stop while the present scope is pushed, edit.escape after pop", () => {
    setPlatformForTests("other");
    const ed = mk();
    const stop = vi.fn();
    ed.keymap.register("present.stop", stop);
    const pop = ed.keymap.pushScope("present");
    expect(ed.keymap.hasScope("present")).toBe(true);
    document.body.dispatchEvent(eventFor("escape", "other"));
    expect(stop).toHaveBeenCalledOnce();
    pop();
    ed.setTool("hand");
    document.body.dispatchEvent(eventFor("escape", "other"));
    expect(stop).toHaveBeenCalledOnce();
    expect(ed.tool).toBe("select");
  });

  it("app scope fires from an input; board scope does not", () => {
    setPlatformForTests("other");
    const ed = mk();
    const save = vi.fn();
    const undo = vi.fn();
    ed.keymap.register("file.save", save);
    ed.keymap.register("edit.undo", undo);
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.dispatchEvent(eventFor("mod+s", "other"));
    input.dispatchEvent(eventFor("mod+z", "other"));
    expect(save).toHaveBeenCalledOnce();
    expect(undo).not.toHaveBeenCalled();
    input.remove();
  });

  it("mod chords fire from a toolbar button but not inside role=menu", () => {
    setPlatformForTests("other");
    const ed = mk();
    const undo = vi.fn();
    const tool = vi.fn();
    ed.keymap.register("edit.undo", undo);
    ed.keymap.register("tool.hand", tool);
    const btn = document.createElement("button");
    document.body.appendChild(btn);
    btn.dispatchEvent(eventFor("mod+z", "other"));
    btn.dispatchEvent(eventFor("h", "other"));
    expect(undo).toHaveBeenCalledOnce();
    expect(tool).not.toHaveBeenCalled();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const item = document.createElement("button");
    menu.appendChild(item);
    document.body.appendChild(menu);
    item.dispatchEvent(eventFor("mod+z", "other"));
    expect(undo).toHaveBeenCalledOnce();
    btn.remove();
    menu.remove();
  });

  it("intercept swallows keys and release restores dispatch", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    const seen: string[] = [];
    const release = ed.keymap.intercept((e) => seen.push(e.key));
    document.body.dispatchEvent(eventFor("h", "other"));
    expect(seen).toEqual(["h"]);
    expect(ed.tool).toBe("select");
    release();
    document.body.dispatchEvent(eventFor("h", "other"));
    expect(ed.tool).toBe("hand");
  });

  it("resolve lists ids for a chord across scopes", () => {
    setPlatformForTests("other");
    const ed = mk();
    const ids = ed.keymap.resolve(eventFor("escape", "other"));
    expect(ids).toEqual(expect.arrayContaining(["edit.escape", "text.finish", "present.stop"]));
    expect(ed.keymap.resolve(eventFor("mod+k", "other"))).toEqual([]);
  });

  it("Shift+Right while presenting steps, does not nudge", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    ed.setSelection(["shape:aaaaaa01"]);
    const next = vi.fn();
    ed.keymap.register("present.next", next);
    const pop = ed.keymap.pushScope("present");
    document.body.dispatchEvent(eventFor("shift+right", "other"));
    pop();
    expect(next).toHaveBeenCalledOnce();
    expect(ed.store.getShape("shape:aaaaaa01")!.x).toBe(0);
  });

  it("presenting: slide keys leave menus, dialogs, listboxes and focused buttons alone", () => {
    setPlatformForTests("other");
    const ed = mk();
    const next = vi.fn();
    const stop = vi.fn();
    ed.keymap.register("present.next", next);
    ed.keymap.register("present.stop", stop);
    const pop = ed.keymap.pushScope("present");
    const btn = document.createElement("button");
    document.body.appendChild(btn);
    for (const role of ["menu", "dialog", "listbox"]) {
      const box = document.createElement("div");
      box.setAttribute("role", role);
      const item = document.createElement("button");
      box.appendChild(item);
      document.body.appendChild(box);
      for (const k of ["right", "space", "pagedown", "escape"]) item.dispatchEvent(eventFor(k, "other"));
      box.remove();
    }
    expect(next).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    // A focused button keeps arrows and Space; PageDown and Esc still work there.
    btn.dispatchEvent(eventFor("right", "other"));
    btn.dispatchEvent(eventFor("space", "other"));
    btn.dispatchEvent(eventFor("shift+space", "other"));
    expect(next).not.toHaveBeenCalled();
    btn.dispatchEvent(eventFor("pagedown", "other"));
    expect(next).toHaveBeenCalledOnce();
    btn.dispatchEvent(eventFor("escape", "other"));
    expect(stop).toHaveBeenCalledOnce();
    // On the board they step.
    document.body.dispatchEvent(eventFor("right", "other"));
    expect(next).toHaveBeenCalledTimes(2);
    btn.remove();
    pop();
  });

  it("presenting: Esc closes an open popover, menu or embed first", () => {
    setPlatformForTests("other");
    const ed = mk();
    const stop = vi.fn();
    ed.keymap.register("present.stop", stop);
    const pop = ed.keymap.pushScope("present");
    const trigger = document.createElement("button");
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "true");
    document.body.appendChild(trigger);
    const closed = vi.fn();
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && closed();
    window.addEventListener("keydown", onEsc);
    document.body.dispatchEvent(eventFor("escape", "other"));
    expect(stop).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalledOnce();
    trigger.setAttribute("aria-expanded", "false");
    ed.embeds.activeId = "shape:embed01";
    document.body.dispatchEvent(eventFor("escape", "other"));
    expect(stop).not.toHaveBeenCalled();
    ed.embeds.activeId = null;
    document.body.dispatchEvent(eventFor("escape", "other"));
    expect(stop).toHaveBeenCalledOnce();
    window.removeEventListener("keydown", onEsc);
    trigger.remove();
    pop();
  });

  it("while a flow is open, presenter slide keys never fire, even when a flow key does not apply", () => {
    setPlatformForTests("other");
    const ed = mk();
    const next = vi.fn();
    const prev = vi.fn();
    const stop = vi.fn();
    ed.keymap.register("present.next", next);
    ed.keymap.register("present.prev", prev);
    ed.keymap.register("present.stop", stop);
    for (const id of ["flow.next", "flow.prev", "flow.toggle", "flow.stop", "flow.hold"] as const) ed.keymap.register(id, () => false);
    const popPresent = ed.keymap.pushScope("present");
    const popFlow = ed.keymap.pushScope("flow");
    for (const k of ["right", "left", "up", "down", "space", "pagedown", "pageup", "escape"]) document.body.dispatchEvent(eventFor(k, "other"));
    expect([next, prev, stop].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    popFlow();
    document.body.dispatchEvent(eventFor("right", "other"));
    expect(next).toHaveBeenCalledOnce();
    popPresent();
  });

  it("IME composition: no scope takes the key", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    ed.textEditor.start("shape:aaaaaa01", true);
    const finish = vi.fn();
    const save = vi.fn();
    ed.keymap.register("text.finish", finish);
    ed.keymap.register("file.save", save);
    const ta = ed.textEditor.el;
    ta.dispatchEvent(eventFor("escape", "other", { isComposing: true }));
    ta.dispatchEvent(eventFor("mod+enter", "other", { keyCode: 229 } as KeyboardEventInit));
    ta.dispatchEvent(eventFor("mod+s", "other", { isComposing: true }));
    expect(finish).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    ed.textEditor.finish();
    const undo = vi.fn();
    ed.keymap.register("edit.undo", undo);
    document.body.dispatchEvent(eventFor("mod+z", "other", { isComposing: true }));
    expect(undo).not.toHaveBeenCalled();
    ta.dispatchEvent(eventFor("escape", "other"));
  });

  it("Mac text editing: Cmd+B is bold, Ctrl+B stays native", () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    ed.textEditor.start("shape:aaaaaa01", true);
    const bold = vi.fn();
    ed.keymap.register("text.bold", bold);
    const ctrlB = new KeyboardEvent("keydown", { key: "b", code: "KeyB", ctrlKey: true, bubbles: true, cancelable: true });
    ed.textEditor.el.dispatchEvent(ctrlB);
    expect(bold).not.toHaveBeenCalled();
    expect(ctrlB.defaultPrevented).toBe(false);
    ed.textEditor.el.dispatchEvent(eventFor("mod+b", "mac"));
    expect(bold).toHaveBeenCalledOnce();
  });

  it("Space with a modifier is not the pan key, so a custom Mod/Alt/Shift+Space fires", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    // mod+space is reserved (Spotlight, input source), so Mod+Shift+Space here.
    setKeyOverrides({ "tool.hand": ["mod+shift+space"], "tool.pen": ["alt+space"], "tool.eraser": ["shift+space"] });
    document.body.dispatchEvent(eventFor("mod+shift+space", "other"));
    expect(ed.tool).toBe("hand");
    document.body.dispatchEvent(eventFor("alt+space", "other"));
    expect(ed.tool).toBe("draw");
    document.body.dispatchEvent(eventFor("shift+space", "other"));
    expect(ed.tool).toBe("eraser");
    // Bare Space still pans (and runs nothing).
    const e = eventFor("space", "other");
    document.body.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(ed.tool).toBe("eraser");
    document.body.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space", bubbles: true }));
  });

  it("AltGr is never a shortcut; Ctrl+Alt+letter overrides are dropped for app keys outside Mac", () => {
    setPlatformForTests("other");
    const ed = mk();
    const save = vi.fn();
    ed.keymap.register("file.save", save);
    const dropped = setKeyOverrides({ "file.save": ["mod+alt+s"] });
    expect(dropped.map((d) => d.reason)).toEqual(["text-key"]);
    setKeyOverrides({});
    const e = eventFor("mod+s", "other");
    Object.defineProperty(e, "getModifierState", { value: (k: string) => k === "AltGraph" });
    document.body.dispatchEvent(e);
    expect(save).not.toHaveBeenCalled();
  });

  it("Ctrl/Cmd+B typed in the board text editor runs bold once", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    ed.textEditor.start("shape:aaaaaa01", true);
    const bold = vi.fn();
    ed.keymap.register("text.bold", bold);
    ed.textEditor.el.dispatchEvent(eventFor("mod+b", "other"));
    expect(bold).toHaveBeenCalledOnce();
  });

  it("bad override chords are dropped and the rest still dispatch", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    setKeyOverrides({ "tool.hand": ["not a chord", "k"] });
    expect(keyOverrides()).toEqual({ "tool.hand": ["k"] });
    document.body.dispatchEvent(eventFor("v", "other"));
    document.body.dispatchEvent(eventFor("k", "other"));
    expect(ed.tool).toBe("hand");
  });

  it("run calls a handler without a key event", () => {
    const ed = mk();
    expect(ed.keymap.run("tool.pen")).toBe(true);
    expect(ed.tool).toBe("draw");
  });

  it("overrides rebind a chord and its label", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    setKeyOverrides({ "tool.hand": ["k"] });
    expect(keyOverrides()).toEqual({ "tool.hand": ["k"] });
    expect(kbd("tool.hand")).toBe("K");
    document.body.dispatchEvent(eventFor("h", "other"));
    expect(ed.tool).toBe("select");
    document.body.dispatchEvent(eventFor("k", "other"));
    expect(ed.tool).toBe("hand");
  });

  it("an app shortcut without Ctrl/Cmd is dropped on load", () => {
    const dropped = setKeyOverrides({ "file.save": ["s"], "text.bold": ["b"], "tool.hand": ["k"] });
    expect(keyOverrides()).toEqual({ "tool.hand": ["k"] });
    expect(dropped.map((d) => [d.id, d.reason])).toEqual([["file.save", "needs-mod"], ["text.bold", "needs-mod"]]);
  });

  it("an unbound action has no key and no label suffix", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    setKeyOverrides({ "tool.hand": [] });
    expect(isRebound("tool.hand")).toBe(true);
    expect(kbd("tool.hand")).toBeUndefined();
    expect(withKey("Hand", "tool.hand")).toBe("Hand");
    document.body.dispatchEvent(eventFor("h", "other"));
    expect(ed.tool).toBe("select");
  });

  it("on a stale clash the custom key wins", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    // V is Select's default: a hand-edited store gives it to Hand too.
    setKeyOverrides({ "tool.hand": ["v"] });
    expect(keyOverrideConflicts().some(([a, b]) => [a, b].includes("tool.hand"))).toBe(true);
    document.body.dispatchEvent(eventFor("v", "other"));
    expect(ed.tool).toBe("hand");
  });

  it("labels follow the override", () => {
    setPlatformForTests("mac");
    setKeyOverrides({ "edit.duplicate": ["mod+shift+k"] });
    expect(kbd("edit.duplicate")).toBe("⌘⇧K");
    expect(withKey("Duplicate", "edit.duplicate")).toBe("Duplicate · ⌘⇧K");
  });
});

describe("shortcut behavior (real handlers)", () => {
  const press = (chord: string, init: KeyboardEventInit = {}) => {
    const e = eventFor(chord, "other", init);
    document.body.dispatchEvent(e);
    return e;
  };

  it("mod+Z undoes, mod+Shift+Z and mod+Y redo", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    expect(ed.store.getShape("shape:aaaaaa01")).toBeTruthy();
    const undo = vi.spyOn(ed, "undo");
    const redo = vi.spyOn(ed, "redo");
    press("mod+z");
    expect(undo).toHaveBeenCalledOnce();
    press("mod+shift+z");
    press("mod+y");
    expect(redo).toHaveBeenCalledTimes(2);
  });

  it("Shift+S does not toggle tools or panels; S runs the shapes panel action", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.setTool("select");
    const panel = vi.fn();
    ed.keymap.register("view.shapesPanel", panel);
    press("shift+s");
    expect(panel).not.toHaveBeenCalled();
    expect(ed.tool).toBe("select");
    press("s");
    expect(panel).toHaveBeenCalledOnce();
  });

  it("Alt+A aligns left only with a selection", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01", 0), geo("shape:aaaaaa02", 300)]);
    ed.store.update("shape:aaaaaa02", { y: 50 });
    let e = press("alt+a");
    expect(e.defaultPrevented).toBe(false);
    ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02"]);
    e = press("alt+a");
    expect(e.defaultPrevented).toBe(true);
    expect(ed.store.getShape("shape:aaaaaa02")!.x).toBe(0);
  });

  it("Shift+R rotates only when something can turn", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01")]);
    expect(press("shift+r").defaultPrevented).toBe(false);
    ed.setSelection(["shape:aaaaaa01"]);
    expect(press("shift+r").defaultPrevented).toBe(true);
    expect(ed.store.getShape("shape:aaaaaa01")!.rotation).toBeCloseTo(Math.PI / 2);
  });

  it("Enter edits text only with one shape selected", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01"), sticky("shape:aaaaaa02", 300)]);
    expect(press("enter").defaultPrevented).toBe(false);
    ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02"]);
    expect(press("enter").defaultPrevented).toBe(false);
    ed.setSelection(["shape:aaaaaa01"]);
    expect(press("enter").defaultPrevented).toBe(true);
    expect(ed.textEditor.editingId).toBe("shape:aaaaaa01");
  });

  it("Escape cascade: interaction, selection, tool", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([geo("shape:aaaaaa01")]);
    ed.setTool("hand");
    ed.setSelection(["shape:aaaaaa01"]);
    ed.startFreeRotate();
    expect(ed.interaction).not.toBeNull();
    press("escape");
    expect(ed.interaction).toBeNull();
    expect(ed.selection.size).toBe(1);
    press("escape");
    expect(ed.selection.size).toBe(0);
    expect(ed.tool).toBe("hand");
    press("escape");
    expect(ed.tool).toBe("select");
  });

  it("arrows nudge only with a selection", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    expect(press("right").defaultPrevented).toBe(false);
    ed.setSelection(["shape:aaaaaa01"]);
    press("right");
    press("shift+down");
    const s = ed.store.getShape("shape:aaaaaa01")!;
    expect([s.x, s.y]).toEqual([1, 10]);
  });

  it("Tab while editing a sticky makes the next sticky; Esc finishes", () => {
    setPlatformForTests("other");
    const ed = mk();
    ed.store.put([sticky("shape:aaaaaa01")]);
    ed.textEditor.start("shape:aaaaaa01", true);
    const ta = ed.textEditor.el;
    ta.dispatchEvent(eventFor("tab", "other"));
    const next = ed.textEditor.editingId;
    expect(next).toBeTruthy();
    expect(next).not.toBe("shape:aaaaaa01");
    expect(ed.store.getShape(next!)!.x).toBeGreaterThan(200);
    ta.dispatchEvent(eventFor("escape", "other"));
    expect(ed.textEditor.editingId).toBeNull();
  });

  it("create.command dispatches on '/' and on Shift+3 ('#'), not on Mod+/", () => {
    setPlatformForTests("other");
    const ed = mk();
    const open = vi.fn();
    const shortcuts = vi.fn();
    ed.keymap.register("create.command", open);
    ed.keymap.register("view.shortcuts", shortcuts);
    ed.focus();
    const t = document.activeElement ?? window;
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "/", code: "Slash", bubbles: true, cancelable: true }));
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "#", code: "Digit3", shiftKey: true, bubbles: true, cancelable: true }));
    expect(open).toHaveBeenCalledTimes(2);
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "/", code: "Slash", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(open).toHaveBeenCalledTimes(2);
    expect(shortcuts).toHaveBeenCalledOnce();
  });

  it("create.command does not fire while editing text or in an input", () => {
    setPlatformForTests("other");
    const ed = mk();
    const open = vi.fn();
    ed.keymap.register("create.command", open);
    ed.store.put([sticky("shape:aaaaaa01")]);
    ed.textEditor.start("shape:aaaaaa01", true);
    ed.textEditor.el.dispatchEvent(new KeyboardEvent("keydown", { key: "#", code: "Digit3", shiftKey: true, bubbles: true, cancelable: true }));
    ed.textEditor.stop();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "/", code: "Slash", bubbles: true, cancelable: true }));
    input.remove();
    expect(open).not.toHaveBeenCalled();
  });

  it("tool keys pick tools; mod+0 and shift+1 zoom", () => {
    setPlatformForTests("mac");
    const ed = mk();
    ed.setTool("select");
    document.body.dispatchEvent(eventFor("r", "mac"));
    expect(ed.tool).toBe("geo");
    const fit = vi.spyOn(ed, "zoomToFit");
    document.body.dispatchEvent(eventFor("shift+1", "mac", { key: "!" }));
    expect(fit).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// Source scans: keep every board key going through the registry.
// ---------------------------------------------------------------------------
const APP_DIR = join(process.cwd(), "src/app");
function sources(dir = APP_DIR): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(APP_DIR, p).split("\\").join("/");

describe("keymap source rules", () => {
  it("no stray key listeners", () => {
    const allow = new Set([
      "engine/editor.ts", "engine/textEditor.ts", "engine/embedLayer.ts", "ui/Shortcuts.tsx", "ui/Toolbar.tsx", "ui/Comments.tsx", "ui/Sidebar.tsx",
      "ui/ThemePicker.tsx", "ui/Collab.tsx", "ui/ContextMenu.tsx", "ui/MenuList.tsx", "ui/collab/CollabBar.tsx",
      "ui/collab/useSession.ts", "ui/contextbar/eyedropper.ts", "ui/contextbar/parts.tsx",
      // Modal first-visit intro (PR 105): Escape closes it, like other dialogs (local.menuClose).
      "ui/IntroDialog.tsx", "ui/DefaultStylesDialog.tsx",
      // Engage modal views (PR 56): Escape closes them.
      "ui/engage/JoinFullscreen.tsx", "ui/engage/ParticipantPanel.tsx",
      // Version history panel (PR 72): Escape and arrow keys inside the panel.
      "ui/VersionHistory.tsx",
    ]);
    const found = sources().filter((f) => /addEventListener\(\s*["']keydown["']|on\([^,]+,\s*["']keydown["']/.test(readFileSync(f, "utf8")));
    const stray = found.map(rel).filter((f) => !allow.has(f));
    expect(stray, "New keydown listener: register a keymap entry instead (packages/schema/src/keymap.ts)").toEqual([]);
  });

  it("every ui action is registered with useAction", () => {
    const all = sources().filter((f) => rel(f).startsWith("ui/")).map((f) => readFileSync(f, "utf8")).join("\n");
    for (const b of MAP.filter((x) => x.host === "ui")) {
      const direct = all.includes(`useAction(editor, "${b.id}"`);
      expect(direct, `${b.id} needs useAction(editor, "${b.id}", ...)`).toBe(true);
    }
  });

  it("pointer mods are read from the registry", () => {
    const src = readFileSync(join(APP_DIR, "engine/tools.ts"), "utf8");
    for (const k of Object.keys(POINTER_MODS)) expect(src, k).toContain(`POINTER_MODS.${k}`);
    expect(src).not.toMatch(/\b(e|start|this\.start)\.(shift|mod)\b/);
  });

  it("no hand-written key labels", () => {
    for (const f of sources()) {
      const r = rel(f);
      if (!r.startsWith("ui/") && !r.startsWith("engine/")) continue;
      if (r === "engine/platform.ts") continue;
      const src = readFileSync(f, "utf8");
      expect(src, r).not.toMatch(/["'`](?:Ctrl|Shift|Alt|Cmd)\+|["'`][^"'`\n]*[⌘⌥⇧]/);
    }
  });
});
