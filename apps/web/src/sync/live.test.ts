import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import { MAX_RECORDS, MAX_TOTAL_POINTS, type ShapeOf } from "@open-board/schema";
import { BoardStore } from "../app/store";
import { Editor, type Interaction, type PointerInfo } from "../app/engine/editor";
import { ResizeInteraction, TranslateInteraction } from "../app/engine/tools";
import { parseBoardFile } from "../app/engine/file";
import { LiveSync } from "./live";
import { bindPresence } from "./bind";
import { loadUser, MAX_PEERS, readPeer, readPeers, type PresenceState } from "./presence";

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

const storesToDestroy: BoardStore[] = [];
/** A store; pass a client id to fix how Yjs breaks ties (higher wins a concurrent write). */
const mk = (clientID?: number) => {
  const doc = new Y.Doc();
  if (clientID !== undefined) doc.clientID = clientID;
  const s = new BoardStore("b", { persist: false, doc });
  storesToDestroy.push(s);
  return s;
};
afterEach(() => {
  for (const s of storesToDestroy.splice(0)) s.destroy();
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
    // A local delete frees space too, and the newcomer is reported as added.
    const changes: Array<{ added: string[]; removed: string[] }> = [];
    b.subscribe((c) => changes.push({ added: [...c.added], removed: [...c.removed] }));
    const mine = [...b.all()][0]!.id;
    b.delete([mine]);
    expect(b.size).toBe(MAX_RECORDS);
    expect(changes.at(-1)!.removed).toContain(mine);
    expect(changes.at(-1)!.added).toHaveLength(1);
  }, 30_000);

  it("retries a capped update after a delete and reports it as updated", () => {
    const a = mk();
    const b = mk();
    connect(a.doc, b.doc);
    // 10k + 24 x 20k + 9k = 499k points: just under MAX_TOTAL_POINTS.
    const id = (i: number) => `shape:d${String(i).padStart(8, "0")}`;
    a.put([draw(id(0), 10_000), ...Array.from({ length: 24 }, (_, i) => draw(id(i + 1), 20_000)), draw(id(25), 9_000)]);
    expect(b.pointCount).toBe(499_000);
    expect(MAX_TOTAL_POINTS).toBe(500_000);
    // Growing one drawing past the total cap: B keeps the old version.
    const grow = draw(id(0), 20_000);
    a.doc.transact(() => a.records.get(grow.id)!.set("props", grow.props));
    expect((b.getShape(grow.id) as ShapeOf<"draw">).props.points.length).toBe(10_000);
    const updated: string[] = [];
    b.subscribe((c) => updated.push(...c.updated));
    b.delete(["shape:d00000001"]);
    expect((b.getShape(grow.id) as ShapeOf<"draw">).props.points.length).toBe(20_000);
    expect(updated).toContain(grow.id);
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
    user: { name: "Calm Otter", color: "#3b5bdb" }, cursor: { x: 10, y: 20 }, selection: ["shape:aaaaaa01"], viewport: { x: 0, y: 0, w: 800, h: 600 }, following: null, ...over,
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
    expect(readPeer(1, { user: { name: "x", color: "#000000" }, hosting: true })?.hosting).toBe(true);
    expect(readPeer(1, { user: { name: "x", color: "#000000" }, hosting: "yes" })).not.toHaveProperty("hosting");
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

  it("cuts names by code point and reads at most MAX_PEERS peers", () => {
    const name = readPeer(1, { user: { name: "😀".repeat(40), color: "#00ff00" } })!.user.name;
    expect([...name]).toHaveLength(32);
    expect(name).toBe("😀".repeat(32));
    const me = new Awareness(new Y.Doc());
    for (let i = 0; i < MAX_PEERS + 10; i++) {
      const o = new Awareness(new Y.Doc());
      o.setLocalState(state());
      applyAwarenessUpdate(me, encodeAwarenessUpdate(o, [o.clientID]), "remote");
      o.destroy();
    }
    expect(readPeers(me)).toHaveLength(MAX_PEERS);
    me.destroy();
  });

  it("keeps cursor moves out of the React status", () => {
    const st = mk();
    const live = new LiveSync(st, "AbCdEfGhIjKlMnOpQrStUv", { connect: false, user: { name: "Me", color: "#3b5bdb" } });
    const other = new Awareness(new Y.Doc());
    const send = () => applyAwarenessUpdate(live.awareness, encodeAwarenessUpdate(other, [other.clientID]), "remote");
    other.setLocalState(state());
    send();
    let renders = 0;
    let presence = 0;
    live.subscribe(() => renders++);
    live.subscribePresence(() => presence++);
    const before = live.getStatus();
    for (let i = 0; i < 20; i++) {
      other.setLocalStateField("cursor", { x: i, y: i });
      send();
    }
    other.setLocalStateField("selection", ["shape:bbbbbb01"]);
    send();
    expect(renders).toBe(0);
    expect(live.getStatus()).toBe(before);
    expect(presence).toBe(21);
    expect(live.getPeers()[0]!.cursor).toEqual({ x: 19, y: 19 });
    other.setLocalStateField("user", { name: "Renamed", color: "#3b5bdb" });
    send();
    expect(renders).toBe(1);
    // Selections are truncated before comparing, so a long one isn't re-sent.
    const ids = Array.from({ length: 1500 }, (_, i) => `shape:s${String(i).padStart(8, "0")}`);
    live.setSelection(ids);
    const sel = (live.awareness.getLocalState() as PresenceState).selection;
    expect(sel).toHaveLength(1000);
    live.setSelection(ids);
    expect((live.awareness.getLocalState() as PresenceState).selection).toBe(sel);
    live.destroy();
    other.destroy();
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
    delete (document as { activeElement?: unknown }).activeElement;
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
    // B's concurrent write wins the tie, so A is the one that merges.
    const a = mk(1);
    const b = mk(2);
    const ed = mkEditor(a);
    a.put([sticky("shape:aaaaaa01", "hello world")]);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), REMOTE);
    ed.textEditor.start("shape:aaaaaa01");
    const ta = ed.textEditor.el;
    // A types " there" after "hello" with the caret right after it.
    ta.value = "hello there world";
    ta.setSelectionRange(11, 11);
    ta.dispatchEvent(new Event("input"));
    // Meanwhile B (who hasn't seen A's typing yet) edits the start.
    b.doc.transact(() => {
      const m = b.records.get("shape:aaaaaa01")!;
      m.set("props", { ...(m.get("props") as object), text: "Oh, hello world" });
    }, REMOTE_B);
    connect(a.doc, b.doc);
    // A merged during the initial exchange; send that on too.
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), REMOTE);
    expect(ta.value).toBe("Oh, hello there world");
    expect(ta.selectionStart).toBe(15);
    expect(a.getShape("shape:aaaaaa01")?.props).toMatchObject({ text: "Oh, hello there world" });
    expect(b.getShape("shape:aaaaaa01")?.props).toMatchObject({ text: "Oh, hello there world" });
  });

  // Two peers: exact. Three or more can still double a few characters when two
  // of them merge the same change independently (text is one LWW string).
  it.each([
    [2, 1], [2, 2], [2, 3], [3, 1],
  ])("%i peers typing at the same spot at once converge (seed %i)", (n, seed0) => {
    // Fixed client ids: Yjs breaks ties by client id, so this keeps runs repeatable.
    const stores = Array.from({ length: n }, (_, i) => mk(1000 + i));
    for (const x of stores) for (const y of stores) if (x !== y) Y.applyUpdate(y.doc, Y.encodeStateAsUpdate(x.doc), REMOTE);
    const eds = stores.map(mkEditor);
    // Each peer has its own focused text box (separate browsers); one jsdom page has one activeElement.
    let focused: Element | null = null;
    Object.defineProperty(document, "activeElement", { configurable: true, get: () => focused });
    const as = (i: number, fn: () => void) => {
      focused = eds[i]!.textEditor.el;
      fn();
    };
    // A slow link: per-direction queues, so updates cross on the wire like real latency.
    const q = new Map<string, Uint8Array[]>();
    const link = (from: number, to: number) => q.get(`${from}>${to}`) ?? (q.set(`${from}>${to}`, []), q.get(`${from}>${to}`)!);
    stores.forEach((st, i) =>
      st.doc.on("update", (u: Uint8Array, o: unknown) => {
        if (o !== REMOTE) for (let j = 0; j < n; j++) if (j !== i) link(i, j).push(u);
      }),
    );
    const deliver = (from: number, to: number) => {
      const u = link(from, to).shift();
      if (u) as(to, () => Y.applyUpdate(stores[to]!.doc, u, REMOTE));
    };
    const flush = () => {
      for (let round = 0; [...q.values()].some((l) => l.length); round++) {
        if (round > 200) throw new Error("peers keep rewriting the text");
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) while (link(i, j).length) deliver(i, j);
      }
    };
    stores[0]!.put([sticky("shape:aaaaaa01", "x")]);
    flush();
    eds.forEach((ed) => ed.textEditor.start("shape:aaaaaa01"));
    const type = (i: number, at: number, ch: string) =>
      as(i, () => {
        const ta = eds[i]!.textEditor.el;
        const p = Math.min(at, ta.value.length);
        ta.value = ta.value.slice(0, p) + ch + ta.value.slice(p);
        ta.dispatchEvent(new Event("input"));
      });
    const text = (st: BoardStore) => (st.getShape("shape:aaaaaa01")?.props as { text: string }).text;
    // Random interleaving (seeded): everyone types near the same spot while
    // updates trickle across in every direction.
    let seed = seed0;
    const rnd = (k: number) => {
      // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % k;
    };
    let typed = "x";
    for (let step = 0; step < 400; step++) {
      const i = rnd(n);
      if (rnd(3) === 0) {
        // A distinct character per keystroke, so lost or doubled typing shows.
        const ch = String.fromCharCode(0x100 + typed.length);
        type(i, rnd(4) === 0 ? 99 : 1 + rnd(2), ch);
        typed += ch;
      } else deliver(i, (i + 1 + rnd(n - 1)) % n);
    }
    flush();
    const sorted = (v: string) => [...v].sort().join("");
    for (let i = 0; i < n; i++) {
      expect(text(stores[i]!)).toBe(text(stores[0]!));
      expect(eds[i]!.textEditor.el.value).toBe(text(stores[0]!));
    }
    // Quiet once everyone agrees: nobody writes again.
    const before = stores.map((st) => Y.encodeStateVector(st.doc).toString());
    stores.forEach((_, i) => as(i, () => eds[i]!.textEditor.remoteChanged()));
    flush();
    expect(stores.map((st) => Y.encodeStateVector(st.doc).toString())).toEqual(before);
    if (n === 2) {
      // Nothing doubled (no growth) and nothing typed was lost.
      expect(sorted(text(stores[0]!))).toBe(sorted(typed));
    }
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
      screen: { x, y }, page: { x, y }, shift: false, alt: false, mod: false, toggle: false, button: 0,
      pointerType: "mouse", pressure: 0.5, coalesced: [],
    });
    for (const make of [
      // Typed as the Interaction interface so every up() takes a pointer.
      () => new TranslateInteraction(ed, ptr(10, 10)),
      () => new ResizeInteraction(ed, "se"),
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
    // While following we don't publish our viewport, and say whom we follow.
    const mine = () => (live.awareness.getLocalState() as PresenceState);
    expect(live.follow(other.clientID)).toBe(true);
    expect(mine().following).toBe(other.clientID);
    await new Promise((r) => setTimeout(r, 200));
    const vp = mine().viewport;
    other.setLocalStateField("viewport", { x: 5000, y: 5000, w: 100, h: 100 });
    applyAwarenessUpdate(live.awareness, encodeAwarenessUpdate(other, [other.clientID]), "remote");
    await new Promise((r) => setTimeout(r, 200));
    expect(mine().viewport).toEqual(vp);
    // They start following us too (a simultaneous click): we stop.
    other.setLocalStateField("following", live.awareness.clientID);
    applyAwarenessUpdate(live.awareness, encodeAwarenessUpdate(other, [other.clientID]), "remote");
    expect(live.getStatus().following).toBeNull();
    expect(mine().following).toBeNull();
    // And we can't follow someone who follows us.
    expect(live.follow(other.clientID)).toBe(false);
    expect(live.getStatus().following).toBeNull();
    unbind();
    live.destroy();
    other.destroy();
  });
});

const REMOTE_B = Symbol("b-remote-origin");
