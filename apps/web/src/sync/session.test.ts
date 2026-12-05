import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../app/store";
import { Editor } from "../app/engine/editor";
import { LiveSync } from "./live";
import { BoardSession } from "./session";

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

const cleanup: Array<() => void> = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

let n = 0;
function peer(name: string) {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  const live = new LiveSync(store, "test-board", { connect: false, user: { name, color: "#1971c2" } });
  // Distinct per-browser keys (both peers share one jsdom localStorage).
  localStorage.setItem("open-board:user-key", `key${name}${n++}abcdef`);
  const s = new BoardSession(ed, live);
  cleanup.push(() => {
    s.destroy();
    live.destroy();
    ed.destroy();
    store.destroy();
  });
  return { store, ed, s };
}
const link = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a), "remote");
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b), "remote");
  a.on("update", (u: Uint8Array, o: unknown) => o !== "remote" && Y.applyUpdate(b, u, "remote"));
  b.on("update", (u: Uint8Array, o: unknown) => o !== "remote" && Y.applyUpdate(a, u, "remote"));
};
const frame = (id: string, x: number, name: string): ShapeOf<"frame"> => ({
  id, type: "frame", parentId: "page:main", index: `a${x}`, x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 800, h: 600, name },
});
const sticky = (id: string): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: "b1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hi" },
});

describe("BoardSession", () => {
  it("presents frames as slides and viewers follow until they move", () => {
    const a = peer("Ann"), b = peer("Bob");
    link(a.store.doc, b.store.doc);
    a.store.put([frame("shape:frameB01", 1000, "Two"), frame("shape:frameA01", 0, "One")]);
    a.s.startPresenting();
    expect(a.s.getView().presenting).toBe(true);
    expect(b.s.getView().presenting).toBe(false);
    expect(b.s.getView().presentation?.frameId).toBe("shape:frameA01");
    a.s.step(1);
    expect(b.s.slideIndex()).toBe(1);
    a.s.step(1); // clamps at the end
    expect(a.s.slideIndex()).toBe(1);
    // Viewer pans: stops following; rejoin follows again.
    b.ed.zoomStep(1);
    expect(b.s.getView().presentDetached).toBe(true);
    b.s.rejoin();
    expect(b.s.getView().presentDetached).toBe(false);
    a.s.stopPresenting();
    expect(b.s.getView().presentation).toBeNull();
  });

  it("private mode hides others' new shapes until reveal", () => {
    const a = peer("Ann"), b = peer("Bob");
    link(a.store.doc, b.store.doc);
    a.s.collab.startPrivateMode(a.s.me());
    b.store.put([sticky("shape:bobsticky")]);
    const s = a.store.getShape("shape:bobsticky")!;
    expect(a.ed.hidden?.(s)).toBe(true);
    expect(b.ed.hidden?.(b.store.getShape("shape:bobsticky")!)).toBe(false);
    // Re-putting the record (as tools do) keeps its tag.
    b.store.put([{ ...sticky("shape:bobsticky"), x: 50 }]);
    expect(a.ed.hidden?.(a.store.getShape("shape:bobsticky")!)).toBe(true);
    b.s.collab.revealPrivate();
    expect(a.ed.hidden).toBeNull();
    // Shapes made after reveal aren't tagged.
    b.store.put([sticky("shape:bobstick2")]);
    expect(a.store.getShape("shape:bobstick2")!.meta.private).toBeUndefined();
  });

  it("counts unread chat until the panel opens, and rate-limits reactions", () => {
    const a = peer("Ann"), b = peer("Bob");
    link(a.store.doc, b.store.doc);
    b.s.collab.sendMessage("hello", b.s.me(), Date.now() + 10);
    expect(a.s.getView().unread).toBe(1);
    expect(b.s.getView().unread).toBe(0);
    a.s.setPanel("chat");
    expect(a.s.getView().unread).toBe(0);
    let sent = 0;
    for (let i = 0; i < 10; i++) if (a.s.react("👍")) sent++;
    expect(sent).toBe(6);
  });

  it("a peer's message dated in the future doesn't hide later unread messages", () => {
    const a = peer("Ann"), b = peer("Bob");
    link(a.store.doc, b.store.doc);
    b.s.collab.sendMessage("from the future", b.s.me(), 8e15);
    a.s.setPanel("chat");
    a.s.setPanel(null);
    expect(a.s.getView().unread).toBe(0);
    b.s.collab.sendMessage("now", b.s.me());
    expect(a.s.getView().unread).toBe(1);
  });

  it("presenting and voting never throw on ids the schema refuses", () => {
    const a = peer("Ann");
    a.s.collab.startVote("v", 2, a.s.me());
    expect(a.s.setBallot(["shape:" + "x".repeat(400)])).toBe(false);
    expect(a.s.setBallot(["shape:okokok"])).toBe(true);
    a.store.put([frame("shape:" + "f".repeat(300), 0, "Long")]);
    expect(() => a.s.startPresenting()).not.toThrow();
    expect(a.s.getView().presentation?.frameId).toBeNull();
  });

  it("keeps the open side panel local to each device", () => {
    const a = peer("Ann"), b = peer("Bob");
    link(a.store.doc, b.store.doc);
    a.s.collab.startTimer(60_000, a.s.me());
    a.s.setPanel("timer");
    expect(a.s.getView().panel).toBe("timer");
    expect(b.s.getView().panel).toBeNull();
    a.s.togglePanel("timer"); // minimize
    expect(a.s.getView().panel).toBeNull();
    expect(a.s.getView().timer).not.toBeNull(); // the timer keeps running
    b.s.togglePanel("poll");
    expect(b.s.getView().panel).toBe("poll");
    expect(a.s.getView().panel).toBeNull();
    // Chat unread still clears while the chat panel is open, and counts again after.
    b.s.collab.sendMessage("hi", b.s.me());
    expect(a.s.getView().unread).toBe(1);
    a.s.setPanel("chat");
    expect(a.s.getView().unread).toBe(0);
    b.s.collab.sendMessage("again", b.s.me());
    expect(a.s.getView().unread).toBe(0);
    a.s.setPanel(null);
    b.s.collab.sendMessage("third", b.s.me());
    expect(a.s.getView().unread).toBe(1);
  });

  it("polls: peers vote, and the poll ends by itself at endsAt", () => {
    vi.useFakeTimers();
    try {
      const a = peer("Ann"), b = peer("Bob");
      link(a.store.doc, b.store.doc);
      a.s.collab.startPoll("Lunch?", ["Pizza", "Salad"], 60_000, a.s.me());
      expect(b.s.getView().poll?.question).toBe("Lunch?");
      expect(b.s.getView().pollOpen).toBe(true);
      expect(b.s.setPollBallot(1)).toBe(true);
      expect(a.s.setPollBallot(5)).toBe(false);
      expect(a.s.collab.pollResults()).toEqual({ voters: 1, counts: [0, 1] });
      let calls = 0;
      cleanup.push(b.s.subscribe(() => calls++));
      vi.advanceTimersByTime(60_001);
      expect(calls).toBeGreaterThan(0);
      expect(a.s.getView().pollOpen).toBe(false);
      expect(b.s.getView().pollOpen).toBe(false);
      expect(b.s.setPollBallot(0)).toBe(false);
      expect(b.s.getView().poll?.question).toBe("Lunch?"); // results stay until cleared
      expect(a.s.collab.pollResults().counts).toEqual([0, 1]);
    } finally {
      vi.useRealTimers();
    }
  });
});
