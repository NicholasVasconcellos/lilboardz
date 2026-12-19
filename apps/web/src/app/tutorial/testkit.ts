/** Shared jsdom setup for tutorial tests: a real Editor on a non-persisted store. */
import { afterEach, beforeAll } from "vitest";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";

export function useEditors() {
  const editors: Editor[] = [];
  beforeAll(() => {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => grad) });
    HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => {
    for (const e of editors.splice(0)) {
      e.destroy();
      e.store.destroy();
    }
  });
  return (store = new BoardStore("tutorial", { persist: false })) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const ed = new Editor(store, el);
    editors.push(ed);
    return ed;
  };
}

/** Lets microtask UI updates and zero timers run. */
export const flush = async (n = 3) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
