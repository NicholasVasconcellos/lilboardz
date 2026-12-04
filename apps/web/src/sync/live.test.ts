import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import { MAX_RECORDS, MAX_TOTAL_POINTS, type ShapeOf } from "@open-board/schema";
import { BoardStore } from "../app/store";
import { Editor, type Interaction, type PointerInfo } from "../app/engine/editor";
import { ResizeInteraction, RotateInteraction, TranslateInteraction } from "../app/engine/tools";
import { parseBoardFile } from "../app/engine/file";
import { LiveSync } from "./live";
import { bindPresence } from "./bind";
import { loadUser, readPeer, readPeers, type PresenceState } from "./presence";

const REMOTE = Symbol("remote");

/** Two docs wired together in memory, like y-webrtc does over the network. */
function connect(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a), REMOTE);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b), REMOTE);
  a.on("update", (u: Uint8Array, origin: unknown) => origin !== REMOTE && Y.applyUpdate(b, u, REMOTE));
  b.on("update", (u: Uint8Array, origin: unknown) => origin !== REMOTE && Y.applyUpdate(a, u, REMOTE));
}

const sticky = (id: string, text = "", x = 0): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text },
});
const draw = (id: string, n: number): ShapeOf<"draw"> => ({
  id, type: "draw", parentId: "page:main", index: "a0", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { points: Array.from({ length: n }, (_, i) => [i % 100, i % 50, 0.5] as [number, number, number]), color: "black", size: "m", isHighlighter: false, isComplete: true },
});

const stores: BoardStore[] = [];
const mk = () => {
  const s = new BoardStore("b", { persist: false });
  stores.push(s);
  return s;
};
afterEach(() => {
  for (const s of stores.splice(0)) s.destroy();
});

describe("store sync between two docs", () => {
  it("syncs records both ways", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    a.put([sticky("shape:aaaaaa01", "from a")]);
    expect(b.getShape("shape:aaaaaa01")?.props).toMatchObject({ text: "from a" });
    b.update("shape:aaaaaa01", { x: 40 });
    expect(a.getShape("shape:aaaaaa01")?.x).toBe(40);
    b.delete(["shape:aaaaaa01"]);
    expect(a.has("shape:aaaaaa01")).toBe(false);
  });

  it("keeps remote edits out of the local undo stack", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    a.put([sticky("shape:aaaaaa01", "a's note")]);
    expect(b.canUndo()).toBe(false);
    b.put([sticky("shape:bbbbbb01", "b's note")]);
    b.update("shape:aaaaaa01", { x: 99 });
    // A's undo removes only A's note; B's note and B's move survive.
    a.undo();
    expect(a.has("shape:aaaaaa01")).toBe(false);
    expect(a.has("shape:bbbbbb01")).toBe(true);
    expect(b.has("shape:aaaaaa01")).toBe(false);
    expect(a.canUndo()).toBe(false);
    b.undo(); // B's move of a deleted note: nothing to restore, no crash
    b.undo();
    expect(a.has("shape:bbbbbb01")).toBe(false);
  });

  it("ignores invalid remote records", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    a.doc.transact(() => {
      const m = new Y.Map<unknown>();
      m.set("id", "shape:evil0001");
      m.set("type", "sticky");
      m.set("props", { text: 5 });
      a.records.set("shape:evil0001", m);
    });
    expect(b.has("shape:evil0001")).toBe(false);
  });
});

describe("board caps", () => {
  it("leaves remote records past MAX_RECORDS out, and lets them in when space frees", () => {
    const a = mk();
    const b = mk();
    let capped = 0;
    b.subscribeLimit((n) => (capped += n));
    connect(a.doc, b.doc);
    // Write straight to A's doc (a malicious peer would not respect caps).
    a.doc.transact(() => {
      for (let i = 0; i < MAX_RECORDS + 5; i++) {
        const r = sticky(`shape:r${String(i).padStart(8, "0")}`);
        const m = new Y.Map<unknown>();
        for (const [k, v] of Object.entries(r)) m.set(k, v);
        a.records.set(r.id, m);
      }
    });
    expect(b.size).toBe(MAX_RECORDS);
    expect(capped).toBe(5);
    // Local writes past the cap are refused too.
    expect(b.put([sticky("shape:local001")])).toBe(1);
    // Free one slot on the other side: a left-out record comes in.
    const someId = [...b.all()][0]!.id;
    a.delete([someId]);
    expect(b.size).toBe(MAX_RECORDS);
  }, 30_000);

  it("caps total draw points", () => {
    const a = mk();
    const b = mk();
    let capped = 0;
    b.subscribeLimit((n) => (capped += n));
    connect(a.doc, b.doc);
    const per = 20_000;
    const n = Math.floor(MAX_TOTAL_POINTS / per) + 2;
    a.doc.transact(() => {
      for (let i = 0; i < n; i++) {
        const r = draw(`shape:d${String(i).padStart(8, "0")}`, per);
        const m = new Y.Map<unknown>();
        for (const [k, v] of Object.entries(r)) m.set(k, v);
        a.records.set(r.id, m);
      }
    });
    expect(b.pointCount).toBeLessThanOrEqual(MAX_TOTAL_POINTS);
    expect(b.size).toBe(Math.floor(MAX_TOTAL_POINTS / per));
    expect(capped).toBe(2);
  }, 30_000);

  it("caps file imports", () => {
    const records = Array.from({ length: MAX_RECORDS + 3 }, (_, i) => sticky(`shape:f${String(i).padStart(8, "0")}`));
    const parsed = parseBoardFile(JSON.stringify({ schemaVersion: 1, name: "big", records }));
    expect(parsed.records.length).toBe(MAX_RECORDS);
    expect(parsed.overLimit).toBe(3);
    const pts = parseBoardFile(JSON.stringify({ schemaVersion: 1, name: "", records: Array.from({ length: 30 }, (_, i) => draw(`shape:p${String(i).padStart(8, "0")}`, 20_000)) }));
    expect(pts.records.length).toBe(25);
    expect(pts.overLimit).toBe(5);
  }, 30_000);
});

describe("presence (awareness)", () => {
  const state = (over: Partial<PresenceState> = {}): PresenceState => ({
    user: { name: "Calm Otter", color: "#3b5bdb" }, cursor: { x: 10, y: 20 }, selection: ["shape:aaaaaa01"], viewport: { x: 0, y: 0, w: 800, h: 600 }, ...over,
  });

  it("round-trips through the awareness wire format", () => {
    const a = new Awareness(new Y.Doc());
    const b = new Awareness(new Y.Doc());
    a.setLocalState(state());
    applyAwarenessUpdate(b, encodeAwarenessUpdate(a, [a.clientID]), "remote");
    const peers = readPeers(b);
    expect(peers).toEqual([{ clientId: a.clientID, ...state(), user: { name: "Calm Otter", color: "#3b5bdb", isAgent: false } }]);
    // Agents are flagged; leaving removes the peer.
    a.setLocalStateField("user", { name: "Claude", color: "#e03131", isAgent: true });
    applyAwarenessUpdate(b, encodeAwarenessUpdate(a, [a.clientID]), "remote");
    expect(readPeers(b)[0]!.user.isAgent).toBe(true);
    a.setLocalState(null);
    applyAwarenessUpdate(b, encodeAwarenessUpdate(a, [a.clientID]), "remote");
    expect(readPeers(b)).toEqual([]);
    a.destroy();
    b.destroy();
  });

  it("sanitizes hostile states", () => {
    expect(readPeer(1, null)).toBeNull();
    expect(readPeer(1, { user: { name: "", color: "#000000" } })).toBeNull();
    expect(readPeer(1, { user: { name: "x", color: "red; background:url(x)" } })).toBeNull();
    const p = readPeer(1, {
      user: { name: "‮evil\u0000" + "x".repeat(100), color: "#00ff00", isAgent: "yes" },
      cursor: { x: Infinity, y: 0 },
      selection: ["shape:okokok01", "<img>", 5, ...Array(5000).fill("shape:aaaaaa01")],
      viewport: { x: 0, y: 0, w: -1, h: 5 },
    })!;
    expect(p.user.name).toMatch(/^evilx+$/);
    expect(p.user.name.length).toBeLessThanOrEqual(32);
    expect(p.user.isAgent).toBe(false);
    expect(p.cursor).toBeNull();
    expect(p.viewport).toBeNull();
    expect(p.selection[0]).toBe("shape:okokok01");
    expect(p.selection.length).toBeLessThanOrEqual(1000);
  });

  it("keeps a random user in storage", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const u = loadUser(storage);
    expect(u.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(loadUser(storage)).toEqual(u);
  });
});

// jsdom has no 2D canvas or ResizeObserver; the engine only needs no-op stand-ins.
beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

describe("editing while others edit", () => {
  const editors: Editor[] = [];
  afterEach(() => {
    for (const e of editors.splice(0)) e.destroy();
  });
  const mkEditor = (store: BoardStore) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const ed = new Editor(store, el);
    editors.push(ed);
    return ed;
  };

  it("merges a remote text change into the open text box and keeps the caret", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    const ed = mkEditor(a);
    a.put([sticky("shape:aaaaaa01", "hello world")]);
    ed.textEditor.start("shape:aaaaaa01");
    const ta = ed.textEditor.el;
    // A types " there" after "hello" with the caret right after it.
    ta.value = "hello there world";
    ta.setSelectionRange(11, 11);
    ta.dispatchEvent(new Event("input"));
    // Meanwhile B (who hasn't seen A's typing) writes a stale text with an edit at the start.
    b.doc.transact(() => {
      const m = b.records.get("shape:aaaaaa01")!;
      m.set("props", { ...(m.get("props") as object), text: "Oh, hello world" });
    }, REMOTE_B);
    expect(ta.value).toBe("Oh, hello there world");
    expect(ta.selectionStart).toBe(15);
    expect(a.getShape("shape:aaaaaa01")?.props).toMatchObject({ text: "Oh, hello there world" });
    expect(b.getShape("shape:aaaaaa01")?.props).toMatchObject({ text: "Oh, hello there world" });
  });

  it("stops editing (no crash) when a remote peer deletes the shape", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    const ed = mkEditor(a);
    a.put([sticky("shape:aaaaaa01", "x"), sticky("shape:aaaaaa02", "y", 300)]);
    ed.textEditor.start("shape:aaaaaa01");
    ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02"]);
    b.delete(["shape:aaaaaa01"]);
    expect(ed.textEditor.editingId).toBeNull();
    expect([...ed.selection]).toEqual(["shape:aaaaaa02"]);
    ed.textEditor.el.dispatchEvent(new Event("input"));
    expect(a.has("shape:aaaaaa01")).toBe(false);
  });

  it("survives a remote delete mid-drag, mid-resize and mid-rotate", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    const ed = mkEditor(a);
    const ptr = (x: number, y: number): PointerInfo => ({
      screen: { x, y }, page: { x, y }, shift: false, alt: false, mod: false, button: 0,
      pointerType: "mouse", pressure: 0.5, coalesced: [],
    });
    for (const make of [
      // Typed as the Interaction interface so every up() takes a pointer.
      () => new TranslateInteraction(ed, ptr(10, 10)),
      () => new ResizeInteraction(ed, "se"),
      () => new RotateInteraction(ed, ptr(10, 10)),
    ]) {
      a.put([sticky("shape:aaaaaa01", "x"), sticky("shape:aaaaaa02", "y", 300)]);
      ed.setSelection(["shape:aaaaaa01", "shape:aaaaaa02"]);
      const it: Interaction = make();
      it.move(ptr(30, 30));
      b.delete(["shape:aaaaaa01"]);
      it.move(ptr(60, 60));
      it.up(ptr(60, 60));
      expect(a.has("shape:aaaaaa01")).toBe(false);
      expect(b.has("shape:aaaaaa01")).toBe(false);
      a.undo(); // only our own change to the surviving note
      expect(a.has("shape:aaaaaa01")).toBe(false);
      a.delete(["shape:aaaaaa02"]);
    }
  });

  it("publishes selection and draws remote peers", async () => {
    const a = mk();
    const ed = mkEditor(a);
    const live = new LiveSync(a, "AbCdEfGhIjKlMnOpQrStUv", { connect: false, user: { name: "Me", color: "#3b5bdb" } });
    const unbind = bindPresence(ed, live);
    a.put([sticky("shape:aaaaaa01")]);
    ed.setSelection(["shape:aaaaaa01"]);
    await new Promise((r) => setTimeout(r, 0));
    expect((live.awareness.getLocalState() as PresenceState).selection).toEqual(["shape:aaaaaa01"]);
    const other = new Awareness(new Y.Doc());
    other.setLocalState({ user: { name: "Bot", color: "#e03131", isAgent: true }, cursor: { x: 1, y: 2 }, selection: [], viewport: { x: 100, y: 100, w: 400, h: 300 } });
    applyAwarenessUpdate(live.awareness, encodeAwarenessUpdate(other, [other.clientID]), "remote");
    expect(ed.peers.map((p) => p.user.name)).toEqual(["Bot"]);
    // Follow mode shows their viewport; our own pan stops it.
    live.follow(other.clientID);
    const v = ed.viewport;
    expect(v.x + v.w / 2).toBeCloseTo(300, 0);
    expect(v.y + v.h / 2).toBeCloseTo(250, 0);
    ed.zoomStep(1);
    expect(live.getStatus().following).toBeNull();
    unbind();
    live.destroy();
    other.destroy();
  });
});

const REMOTE_B = Symbol("b-remote-origin");
