import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { createVersion } from "@open-board/schema/versions";
import { BoardStore } from "../store/store";
import { Editor } from "../engine/editor";
import { VersionHistory } from "../versions/history";
import { HistoryMode, LIVE_PREVIEW_MS } from "./VersionHistory";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

const sticky = (id: string, x = 0): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hi" },
});
const ana = { key: "user-a", name: "Ana", color: "#3b5bdb" };
const bot = { key: "agent-1", name: "Helper", color: "#2f9e44", isAgent: true };

let root: Root;
let host: HTMLDivElement;
let editor: Editor;
let history: VersionHistory;
let onExit: ReturnType<typeof vi.fn<() => void>>;

beforeEach(async () => {
  const store = new BoardStore("test-board", { persist: false });
  const stage = document.createElement("div");
  document.body.appendChild(stage);
  editor = new Editor(store, stage);
  history = new VersionHistory(store, { me: () => ana, privateMode: () => false });
  await Promise.resolve();
  const now = Date.now();
  const content = (x: number) => ({ meta: { name: "", icon: "" as const }, records: [sticky("shape:aaaaaa01", x)] });
  // Oldest first: a named version, then three autosaves (one group), then the board moves on.
  createVersion(store.doc, { by: ana, kind: "manual", name: "Kickoff", content: content(0), now: now - 50_000 });
  for (let i = 1; i <= 3; i++) createVersion(store.doc, { by: bot, kind: "auto", content: content(i * 10), now: now - 40_000 + i * 1000 });
  store.put([sticky("shape:aaaaaa01", 500), sticky("shape:aaaaaa02")]);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  onExit = vi.fn<() => void>();
  await act(async () => root.render(<HistoryMode editor={editor} history={history} onExit={onExit} />));
});

afterEach(() => {
  act(() => root.unmount());
  history.destroy();
  editor.destroy();
  editor.store.destroy();
  host.remove();
});

const buttons = (text: string | RegExp) =>
  [...host.querySelectorAll("button")].filter((b) => (typeof text === "string" ? b.textContent === text : text.test(b.textContent ?? "")));
const click = (el: Element) => act(() => (el as HTMLElement).click());

describe("HistoryMode", () => {
  it("suspends the live editor and lists versions under the current one", () => {
    expect(editor.isSuspended).toBe(true);
    const rows = [...host.querySelectorAll(".ob-ver-main")].map((b) => b.querySelector(".ob-ver-title")?.textContent);
    expect(rows).toEqual(["Current version", "Autosave", "Kickoff"]);
    expect(host.querySelector(".ob-ver-main")?.getAttribute("aria-current")).toBe("true");
    expect(host.textContent).toContain("Helper");
    expect(host.querySelector(".ob-ver-ai")?.textContent).toBe("AI");
  });

  it("follows private mode changes made while history is open", () => {
    const spy = vi.spyOn(Editor.prototype, "setHidden");
    try {
      const hide = () => true;
      act(() => editor.setHidden(hide));
      // The live editor, then the preview one.
      expect(spy.mock.contexts.filter((c) => c !== editor)).toHaveLength(1);
      expect(spy.mock.calls.map((c) => c[0])).toEqual([hide, hide]);
      act(() => editor.setHidden(null));
      expect(spy.mock.calls.at(-1)?.[0]).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("follows live edits on Current version at most every LIVE_PREVIEW_MS", () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(BoardStore.prototype, "restore");
    const all = vi.spyOn(BoardStore.prototype, "all");
    try {
      for (let i = 0; i < 10; i++) act(() => editor.store.update("shape:aaaaaa01", { x: 600 + i }));
      expect(spy.mock.contexts.filter((c) => c !== editor.store)).toHaveLength(0);
      act(() => void vi.advanceTimersByTime(LIVE_PREVIEW_MS));
      const previews = spy.mock.contexts.filter((c) => c !== editor.store) as BoardStore[];
      expect(previews).toHaveLength(1);
      expect(previews[0]!.getShape("shape:aaaaaa01")?.x).toBe(609);
      // Only the touched record is diffed and written, not the whole board.
      expect(all).not.toHaveBeenCalled();
      expect(spy.mock.calls.at(-1)![0]).toMatchObject({ deletes: [], updated: 1, added: 0, puts: [{ id: "shape:aaaaaa01" }] });
      expect(previews[0]!.getShape("shape:aaaaaa02")).toBeDefined();
      // A delete reaches the preview too.
      act(() => editor.store.delete(["shape:aaaaaa02"]));
      act(() => void vi.advanceTimersByTime(LIVE_PREVIEW_MS));
      expect(spy.mock.calls.at(-1)![0]).toMatchObject({ deletes: ["shape:aaaaaa02"], puts: [] });
      expect(previews[0]!.getShape("shape:aaaaaa02")).toBeUndefined();
    } finally {
      spy.mockRestore();
      all.mockRestore();
      vi.useRealTimers();
    }
  });

  it("expands a run of autosaves in place", () => {
    const more = buttons("2 more autosaves")[0]!;
    click(more);
    expect(host.querySelectorAll(".ob-ver-row.is-nested")).toHaveLength(2);
    click(buttons("Hide")[0]!);
    expect(host.querySelectorAll(".ob-ver-row.is-nested")).toHaveLength(0);
  });

  it("filters to named versions", () => {
    const sw = host.querySelector("[role=switch]")!;
    click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    const rows = [...host.querySelectorAll(".ob-ver-main .ob-ver-title")].map((t) => t.textContent);
    expect(rows).toEqual(["Current version", "Kickoff"]);
  });

  it("previews a version, then restores it only after confirming", () => {
    const kickoff = [...host.querySelectorAll(".ob-ver-main")].find((b) => b.textContent?.includes("Kickoff"))!;
    click(kickoff);
    expect(kickoff.getAttribute("aria-current")).toBe("true");
    expect(host.querySelector(".ob-ver-banner")?.textContent).toContain("Kickoff");
    // The live board is untouched by the preview.
    expect(editor.store.getShape("shape:aaaaaa01")?.x).toBe(500);
    click(buttons("Restore this version")[0]!);
    expect(host.querySelector("[role=alertdialog]")?.textContent).toContain("Everyone will see the change");
    click(buttons("Cancel")[0]!);
    expect(host.querySelector("[role=alertdialog]")).toBeNull();
    expect(editor.store.getShape("shape:aaaaaa01")?.x).toBe(500);
    click(buttons("Restore this version")[0]!);
    click(buttons("Restore")[0]!);
    expect(editor.store.getShape("shape:aaaaaa01")?.x).toBe(0);
    expect(editor.store.has("shape:aaaaaa02")).toBe(false);
    expect(onExit).toHaveBeenCalled();
    expect(history.getList().slice(0, 2).map((h) => h.kind)).toEqual(["restore", "before-restore"]);
  });

  it("disables restore for the current version and leaves on Escape", () => {
    expect(buttons("Restore this version")[0]!.hasAttribute("disabled")).toBe(true);
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));
    expect(onExit).toHaveBeenCalled();
  });
});
