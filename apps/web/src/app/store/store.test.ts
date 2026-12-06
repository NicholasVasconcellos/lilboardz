import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { MAX_TOTAL_SVG_BYTES, META_MAP, ROOT_MAP, sanitizeSvg, type ShapeOf } from "@open-board/schema";
import { createVersion, listVersions, restorePlan } from "@open-board/schema/versions";
import { BoardStore, BRIDGE_ORIGIN, type StoreChange } from "./store";

const sticky = (id: string, over: Partial<ShapeOf<"sticky">> = {}): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: "a0", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hi" },
  ...over,
});

const mk = () => new BoardStore("test-board", { persist: false });

describe("BoardStore", () => {
  it("stores records as flat Y.Maps with whole-JSON props", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01")]);
    const ymap = s.records.get("shape:aaaaaa01")!;
    expect(ymap).toBeInstanceOf(Y.Map);
    expect(ymap.get("x")).toBe(0);
    expect(ymap.get("props")).toMatchObject({ text: "hi", color: "yellow" });
    expect(s.getShape("shape:aaaaaa01")?.type).toBe("sticky");
  });

  it("reads legacy emoji icons as ids without rewriting, and stores ids", () => {
    const s = mk();
    const meta = s.doc.getMap(META_MAP);
    meta.set("icon", "🚀");
    expect(s.getIcon()).toBe("rocket");
    expect(meta.get("icon")).toBe("🚀");
    s.setIcon("bulb");
    expect(meta.get("icon")).toBe("bulb");
    expect(s.getIcon()).toBe("bulb");
    meta.set("icon", "<img>");
    expect(s.getIcon()).toBe("");
  });

  it("rejects invalid local records", () => {
    const s = mk();
    const bad = { ...sticky("shape:aaaaaa02"), props: { w: -5 } };
    s.put([bad as never]);
    expect(s.has("shape:aaaaaa02")).toBe(false);
    expect(s.records.has("shape:aaaaaa02")).toBe(false);
    s.put([sticky("shape:aaaaaa03")]);
    s.update("shape:aaaaaa03", { x: Number.NaN });
    expect(s.getShape("shape:aaaaaa03")?.x).toBe(0);
  });

  it("ignores invalid remote records and drops records that become invalid", () => {
    const s = mk();
    const remote = new Y.Doc();
    const root = remote.getMap(ROOT_MAP);
    remote.transact(() => {
      const good = new Y.Map();
      for (const [k, v] of Object.entries(sticky("shape:remote01"))) good.set(k, v);
      root.set("shape:remote01", good);
      const evil = new Y.Map();
      for (const [k, v] of Object.entries(sticky("shape:remote02", { props: { text: "<img onerror=x>" } as never }))) evil.set(k, v);
      evil.set("type", "script");
      root.set("shape:remote02", evil);
      root.set("shape:remote03", new Y.Map());
    });
    const changes: StoreChange[] = [];
    s.subscribe((c) => changes.push(c));
    Y.applyUpdate(s.doc, Y.encodeStateAsUpdate(remote), "remote");
    expect(s.has("shape:remote01")).toBe(true);
    expect(s.has("shape:remote02")).toBe(false);
    expect(s.has("shape:remote03")).toBe(false);
    expect(changes.at(-1)?.added.has("shape:remote01")).toBe(true);
    expect(changes.at(-1)?.local).toBe(false);

    // A remote edit that breaks the record removes it from the cache.
    const sv = Y.encodeStateVector(remote);
    remote.transact(() => (root.get("shape:remote01") as Y.Map<unknown>).set("x", "not a number"));
    Y.applyUpdate(s.doc, Y.encodeStateAsUpdate(remote, sv), "remote");
    expect(s.has("shape:remote01")).toBe(false);
    expect(changes.at(-1)?.removed.has("shape:remote01")).toBe(true);
  });

  it("merges props on update and reports local changes with previous values", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa04")]);
    const changes: StoreChange[] = [];
    s.subscribe((c) => changes.push(c));
    s.update("shape:aaaaaa04", { x: 10, props: { text: "changed" } });
    const r = s.getShape("shape:aaaaaa04") as ShapeOf<"sticky">;
    expect(r.x).toBe(10);
    expect(r.props.text).toBe("changed");
    expect(r.props.color).toBe("yellow");
    expect(changes).toHaveLength(1);
    expect(changes[0]!.local).toBe(true);
    expect(changes[0]!.updated.has("shape:aaaaaa04")).toBe(true);
    expect((changes[0]!.prev.get("shape:aaaaaa04") as ShapeOf<"sticky">).x).toBe(0);
  });

  it("undoes local changes only, one step per transaction (merge folds steps)", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa05")]);
    s.update("shape:aaaaaa05", { x: 1 });
    s.update("shape:aaaaaa05", { x: 2 }, { merge: true });
    s.update("shape:aaaaaa05", { x: 3 }, { merge: true });
    // A remote edit is not on our undo stack.
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(s.doc));
    const sv = Y.encodeStateVector(remote);
    remote.transact(() => (remote.getMap(ROOT_MAP).get("shape:aaaaaa05") as Y.Map<unknown>).set("y", 99));
    Y.applyUpdate(s.doc, Y.encodeStateAsUpdate(remote, sv), "remote");
    expect(s.getShape("shape:aaaaaa05")?.y).toBe(99);

    s.undo();
    expect(s.getShape("shape:aaaaaa05")?.x).toBe(0);
    expect(s.getShape("shape:aaaaaa05")?.y).toBe(99);
    s.undo();
    expect(s.has("shape:aaaaaa05")).toBe(false);
    s.redo();
    expect(s.getShape("shape:aaaaaa05")?.x).toBe(0);
  });

  it("deletes records and keeps the board name in meta", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa06")]);
    s.delete(["shape:aaaaaa06"]);
    expect(s.has("shape:aaaaaa06")).toBe(false);
    s.setName("Retro");
    expect(s.getName()).toBe("Retro");
    expect(s.meta.get("schemaVersion")).toBe(1);
  });
});

describe("BoardStore undo steps", () => {
  it("a step whose first write is a no-op never merges into the previous action", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01")]);
    s.update("shape:aaaaaa01", { x: 50 }); // previous, unrelated action
    const before = s.undoManager.undoStack.length;
    const step = s.beginStep();
    s.update("shape:aaaaaa01", { x: 50 }, { merge: step }); // no change, no undo item
    s.update("shape:aaaaaa01", { x: 80 }, { merge: step });
    s.update("shape:aaaaaa01", { x: 90 }, { merge: step });
    expect(s.undoManager.undoStack.length).toBe(before + 1);
    expect(s.rollbackStep(step)).toBe(true);
    expect(s.getShape("shape:aaaaaa01")?.x).toBe(50);
    expect(s.undoManager.undoStack.length).toBe(before);
    expect(s.canRedo()).toBe(false);
  });

  it("rolling back a step that wrote nothing does nothing", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01")]);
    s.update("shape:aaaaaa01", { x: 50 });
    const step = s.beginStep();
    expect(s.rollbackStep(step)).toBe(false);
    expect(s.getShape("shape:aaaaaa01")?.x).toBe(50);
  });

  it("reports how many records a put rejected", () => {
    const s = mk();
    const seen: number[] = [];
    s.subscribeRejected((n) => seen.push(n));
    const n = s.put([sticky("shape:aaaaaa01"), { ...sticky("shape:aaaaaa02"), index: "x".repeat(65) }]);
    expect(n).toBe(1);
    expect(seen).toEqual([1]);
  });

  it("folds a housekeeping rewrite into the next step", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01")]);
    const before = s.undoManager.undoStack.length;
    s.rewrite([["shape:aaaaaa01", { index: "a5" }]]);
    const step = s.beginStep();
    s.update("shape:aaaaaa01", { x: 10 }, { merge: step });
    expect(s.undoManager.undoStack.length).toBe(before + 1);
    s.rollbackStep(step);
    expect(s.getShape("shape:aaaaaa01")?.x).toBe(0);
  });

  it("keeps icons past the total SVG budget out of the store", () => {
    // ~90 KB of cleaned SVG per icon.
    const svg = sanitizeSvg(`<svg viewBox="0 0 10 10"><path d="M0 0${" L1 1".repeat(18_000)}"/></svg>`).svg;
    const per = svg.length;
    const fit = Math.floor(MAX_TOTAL_SVG_BYTES / per);
    const icon = (i: number): ShapeOf<"icon"> => ({
      id: `shape:i${String(i).padStart(7, "0")}`, type: "icon", parentId: "page:main", index: "a0", x: 0, y: 0, rotation: 0, opacity: 1,
      isLocked: false, meta: {}, props: { w: 64, h: 64, svg, name: "x", color: "black" },
    } as ShapeOf<"icon">);
    const s = mk();
    let capped = 0;
    s.subscribeLimit((n) => (capped += n));
    const remote = new Y.Doc();
    const root = remote.getMap(ROOT_MAP);
    remote.transact(() => {
      for (let i = 0; i < fit + 3; i++) {
        const m = new Y.Map();
        for (const [k, v] of Object.entries(icon(i))) m.set(k, v);
        root.set(icon(i).id, m);
      }
    });
    Y.applyUpdate(s.doc, Y.encodeStateAsUpdate(remote), "remote");
    expect(s.size).toBe(fit);
    expect(capped).toBe(3);
    // Local writes past the budget are refused too.
    s.put([icon(fit + 10)]);
    expect(s.has(icon(fit + 10).id)).toBe(false);
  }, 30_000);
});

describe("BoardStore.setResults", () => {
  const card = (id: string): ShapeOf<"activity"> => ({
    id, type: "activity", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 480, h: 360, def: { kind: "future", title: "Q" } },
  }) as ShapeOf<"activity">;
  const snap = { session: "sess1", rev: 0, state: "open" as const, hidden: false, respondents: 2, data: null };

  it("updates the cached record, fires a non-local change and adds no undo step", () => {
    const s = mk();
    s.put([card("shape:card0001")]);
    const changes: StoreChange[] = [];
    s.subscribe((c) => changes.push(c));
    const undo = s.undoManager.undoStack.length;
    expect(s.setResults("shape:card0001", snap)).toBe(true);
    expect((s.getShape("shape:card0001") as { results?: unknown }).results).toEqual(snap);
    expect(s.records.get("shape:card0001")!.get("results")).toEqual(snap);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.local).toBe(false);
    expect(changes[0]!.origin).toBe(BRIDGE_ORIGIN);
    expect(changes[0]!.updated.has("shape:card0001")).toBe(true);
    expect(s.undoManager.undoStack.length).toBe(undo);
    // Same value: no write.
    expect(s.setResults("shape:card0001", { ...snap })).toBe(false);
    expect(changes).toHaveLength(1);
    // Invalid snapshot or not an activity: refused.
    expect(s.setResults("shape:card0001", { ...snap, respondents: -1 })).toBe(false);
    s.put([sticky("shape:aaaaaa09")]);
    expect(s.setResults("shape:aaaaaa09", snap)).toBe(false);
  });

  it("undo of an earlier props edit still works after a setResults, and keeps results", () => {
    const s = mk();
    s.put([card("shape:card0002")]);
    s.update("shape:card0002", { props: { w: 600 } });
    s.setResults("shape:card0002", snap);
    s.undo();
    const r = s.getShape("shape:card0002") as ShapeOf<"activity"> & { results?: unknown };
    expect(r.props.w).toBe(480);
    expect(r.results).toEqual(snap);
    s.redo();
    expect((s.getShape("shape:card0002") as ShapeOf<"activity">).props.w).toBe(600);
    s.setResults("shape:card0002", null);
    expect((s.getShape("shape:card0002") as { results?: unknown }).results).toBeNull();
  });
});

describe("BoardStore style defaults", () => {
  it("round trips, validates remote values and deletes when empty", () => {
    const s = mk();
    let calls = 0;
    s.subscribeMeta(() => calls++);
    expect(s.getStyleDefaults()).toEqual({});
    s.setStyleDefaults({ sticky: { color: "pink" }, arrow: { kind: "elbow" } });
    expect(s.getStyleDefaults()).toEqual({ sticky: { color: "pink" }, arrow: { kind: "elbow" } });
    expect(calls).toBe(1);
    s.setStyleDefaults({ sticky: { color: "pink" }, arrow: { kind: "elbow" } });
    expect(calls).toBe(1);
    s.doc.getMap(META_MAP).set("styleDefaults", { sticky: { color: "evil", w: 300 }, x: 1 });
    expect(s.getStyleDefaults()).toEqual({ sticky: { w: 300 } });
    s.setStyleDefaults({});
    expect(s.doc.getMap(META_MAP).has("styleDefaults")).toBe(false);
    s.doc.getMap(META_MAP).set("styleDefaults", "garbage");
    expect(s.getStyleDefaults()).toEqual({});
  });

  it("is an undo step", () => {
    const s = mk();
    s.setStyleDefaults({ geo: { fill: "solid" } });
    s.undoManager.undo();
    expect(s.getStyleDefaults()).toEqual({});
  });
});

describe("BoardStore version restore", () => {
  const me = { key: "user-a", name: "Ana", color: "#3b5bdb" };
  const content = (s: BoardStore) => ({ meta: s.metaSnapshot(), records: [...s.all()] });

  it("restores in one undo step, and undo brings the board back", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01"), sticky("shape:aaaaaa02")]);
    s.setName("Before");
    const target = content(s);
    s.update("shape:aaaaaa01", { x: 99 });
    s.delete(["shape:aaaaaa02"]);
    s.put([sticky("shape:aaaaaa03")]);
    s.setName("After");
    const before = s.undoManager.undoStack.length;
    const plan = restorePlan(s.all(), s.metaSnapshot(), target);
    expect(plan).toMatchObject({ added: 1, updated: 1, removed: 1 });
    expect(s.restore(plan)).toBe(0);
    expect(s.undoManager.undoStack.length).toBe(before + 1);
    expect(s.getShape("shape:aaaaaa01")?.x).toBe(0);
    expect(s.has("shape:aaaaaa02")).toBe(true);
    expect(s.has("shape:aaaaaa03")).toBe(false);
    expect(s.getName()).toBe("Before");
    s.undo();
    expect(s.getShape("shape:aaaaaa01")?.x).toBe(99);
    expect(s.has("shape:aaaaaa02")).toBe(false);
    expect(s.has("shape:aaaaaa03")).toBe(true);
    expect(s.getName()).toBe("After");
  });

  it("doesn't rewrite fields that differ only in key order (decoded versions sort keys)", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01")]);
    const target = { meta: s.metaSnapshot(), records: [...s.all()].map((r) => ({ ...r, x: 42, props: Object.fromEntries(Object.entries((r as { props: object }).props).reverse()) }) as typeof r) };
    const ymap = s.doc.getMap<Y.Map<unknown>>(ROOT_MAP).get("shape:aaaaaa01")!;
    let keys: string[] = [];
    ymap.observe((e) => (keys = [...e.keysChanged].sort()));
    s.restore(restorePlan(s.all(), s.metaSnapshot(), target));
    expect(keys).toEqual(["x"]);
  });

  it("keeps the versions map when the restore is undone", () => {
    const s = mk();
    s.put([sticky("shape:aaaaaa01")]);
    const target = content(s);
    s.update("shape:aaaaaa01", { x: 5 });
    s.restore(restorePlan(s.all(), s.metaSnapshot(), target));
    const r = createVersion(s.doc, { by: me, kind: "restore", content: content(s) });
    expect(r.ok).toBe(true);
    s.undo();
    expect(s.getShape("shape:aaaaaa01")?.x).toBe(5);
    expect(listVersions(s.doc)).toHaveLength(1);
  });

  it("raw puts don't tag private-mode items; hidden private records survive a restore", () => {
    const s = mk();
    const other = { session: "sess-1", key: "user-b" };
    s.put([sticky("shape:aaaaaa01")]);
    const target = content(s);
    s.put([sticky("shape:hidden01", { meta: { private: other } })]);
    s.privateTag = { session: "sess-1", key: "user-a" };
    s.update("shape:aaaaaa01", { x: 40 });
    // Snapshots hold the full board, hidden items included; restoring one keeps their tag as stored.
    const withHidden = content(s);
    s.restore(restorePlan(s.all(), s.metaSnapshot(), target));
    expect(s.has("shape:hidden01")).toBe(false);
    s.restore(restorePlan(s.all(), s.metaSnapshot(), withHidden));
    expect((s.getShape("shape:hidden01")?.meta as { private?: unknown }).private).toEqual(other);
    s.put([sticky("shape:aaaaaa09")], { raw: true });
    expect((s.getShape("shape:aaaaaa09")?.meta as { private?: unknown }).private).toBeUndefined();
    s.put([sticky("shape:aaaaaa10")]);
    expect((s.getShape("shape:aaaaaa10")?.meta as { private?: unknown }).private).toEqual(s.privateTag);
  });

  it("restores board meta, including a theme that was removed", () => {
    const s = mk();
    s.setIcon("bulb");
    const target = content(s);
    expect(target.meta.theme).toBeUndefined();
    s.setThemeId("midnight");
    s.setIcon("");
    s.setName("New name");
    expect(s.metaSnapshot().theme).toBe("midnight");
    s.restore(restorePlan(s.all(), s.metaSnapshot(), target));
    expect(s.getThemeId()).toBeUndefined();
    expect(s.getIcon()).toBe("bulb");
    expect(s.getName()).toBe("");
  });

  it("a remote peer converges after a restore", () => {
    const s = mk();
    const peer = new BoardStore("peer", { persist: false });
    const sync = () => {
      Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(s.doc, Y.encodeStateVector(peer.doc)), "remote");
      Y.applyUpdate(s.doc, Y.encodeStateAsUpdate(peer.doc, Y.encodeStateVector(s.doc)), "remote");
    };
    s.put([sticky("shape:aaaaaa01"), sticky("shape:aaaaaa02")]);
    const target = content(s);
    sync();
    peer.update("shape:aaaaaa01", { x: 300 });
    peer.put([sticky("shape:aaaaaa03")]);
    sync();
    s.restore(restorePlan(s.all(), s.metaSnapshot(), target));
    sync();
    const ids = (b: BoardStore) => [...b.all()].map((r) => r.id).sort();
    expect(ids(peer)).toEqual(ids(s));
    expect(peer.getShape("shape:aaaaaa01")?.x).toBe(0);
    peer.destroy();
  });
});
