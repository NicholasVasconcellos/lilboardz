import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { ShapeOf } from "@open-board/schema";
import { AUTO_VERSION_INTERVAL_MS, VERSIONS_MAP, createVersion, listVersions } from "@open-board/schema/versions";
import { BoardStore } from "../store/store";
import { AUTO_JITTER_MAX_MS, VersionHistory, partialPlan } from "./history";

const sticky = (id: string, x = 0): ShapeOf<"sticky"> => ({
  id, type: "sticky", parentId: "page:main", index: "a0", x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hi" },
});

const ana = { key: "user-a", name: "Ana", color: "#3b5bdb" };
const bo = { key: "user-b", name: "Bo", color: "#2f9e44" };
const T0 = Date.UTC(2026, 5, 1, 9, 0, 0);
const MIN = 60_000;

let cleanups: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => {
  cleanups.forEach((c) => c());
  cleanups = [];
  vi.useRealTimers();
});

async function mk(opts: { privateMode?: () => boolean; random?: () => number; store?: BoardStore } = {}) {
  const store = opts.store ?? new BoardStore("test-board", { persist: false });
  const h = new VersionHistory(store, { me: () => ana, privateMode: opts.privateMode ?? (() => false), random: opts.random ?? (() => 0) });
  cleanups.push(() => {
    h.destroy();
    store.destroy();
  });
  await Promise.resolve();
  return { store, h };
}

const versions = (s: BoardStore) => listVersions(s.doc);

describe("VersionHistory autosave", () => {
  it("saves once 30 minutes after the first edit, after the jitter", async () => {
    const { store } = await mk({ random: () => 0.5 });
    store.put([sticky("shape:aaaaaa01")]);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS - MIN);
    expect(versions(store)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(versions(store)).toHaveLength(0); // still in the 2–30 s jitter
    await vi.advanceTimersByTimeAsync(AUTO_JITTER_MAX_MS);
    const [v] = versions(store);
    expect(v).toMatchObject({ kind: "auto", by: ana, counts: { records: 1 } });
    // More edits right away wait for the next interval.
    store.update("shape:aaaaaa01", { x: 5 });
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(versions(store)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS);
    expect(versions(store)).toHaveLength(2);
  });

  it("re-checks after the jitter: no save when a peer saved first", async () => {
    const { store } = await mk({ random: () => 1 });
    store.put([sticky("shape:aaaaaa01")]);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + 1_000);
    // A peer's version arrives while we wait out the jitter.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(store.doc));
    createVersion(peer, { by: bo, kind: "auto", content: { meta: { name: "", icon: "" }, records: [sticky("shape:aaaaaa01", 7)] } });
    Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(store.doc)), "remote");
    await vi.advanceTimersByTimeAsync(AUTO_JITTER_MAX_MS * 2);
    expect(versions(store).map((v) => v.by.key)).toEqual(["user-b"]);
  });

  it("skips empty boards, duplicates and private mode", async () => {
    let priv = true;
    const { store } = await mk({ privateMode: () => priv });
    store.put([sticky("shape:aaaaaa01")]);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + AUTO_JITTER_MAX_MS);
    expect(versions(store)).toHaveLength(0);
    priv = false;
    store.delete(["shape:aaaaaa01"]);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + AUTO_JITTER_MAX_MS);
    expect(versions(store)).toHaveLength(0); // empty board
    store.put([sticky("shape:aaaaaa02")]);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + AUTO_JITTER_MAX_MS);
    expect(versions(store)).toHaveLength(1);
    // Edit and undo: same content as the newest version.
    store.update("shape:aaaaaa02", { x: 9 });
    store.undo();
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + AUTO_JITTER_MAX_MS);
    expect(versions(store)).toHaveLength(1);
  });

  it("waits a full interval after an autosave that didn't fit (history full)", async () => {
    const { store, h } = await mk();
    // Six forged named versions of 1 MiB each: the named budget is used up.
    const map = store.doc.getMap<unknown>(VERSIONS_MAP);
    store.doc.transact(() => {
      for (let i = 0; i < 6; i++) {
        const id = `named-${i}`;
        const at = T0 - (i + 1) * MIN;
        map.set(`h:${id}`, { v: 1, id, at, by: bo, kind: "manual", name: `n${i}`, counts: { records: 0 }, bytes: 1024 * 1024, rawBytes: 1, hash: "0123456789abcdef" });
        map.set(`d:${id}`, new Uint8Array(1024 * 1024));
      }
    });
    const current = vi.spyOn(h, "current");
    store.put([sticky("shape:aaaaaa01")]);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + AUTO_JITTER_MAX_MS);
    expect(current).toHaveBeenCalledTimes(1);
    // Edits right after the failure don't re-encode the board every few seconds.
    for (let i = 0; i < 5; i++) {
      store.update("shape:aaaaaa01", { x: i + 1 });
      await vi.advanceTimersByTimeAsync(AUTO_JITTER_MAX_MS);
    }
    expect(current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS);
    expect(current).toHaveBeenCalledTimes(2);
    expect(versions(store).filter((v) => v.kind === "auto")).toHaveLength(0);
  });

  it("saves when the tab is hidden after edits (newest at least 5 min old)", async () => {
    const { store } = await mk();
    const hide = (state: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    cleanups.push(() => hide("visible"));
    hide("hidden");
    expect(versions(store)).toHaveLength(0); // no edits yet
    hide("visible");
    store.put([sticky("shape:aaaaaa01")]);
    hide("hidden");
    expect(versions(store)).toHaveLength(1);
    hide("visible");
    store.update("shape:aaaaaa01", { x: 3 });
    await vi.advanceTimersByTimeAsync(MIN);
    hide("hidden");
    expect(versions(store)).toHaveLength(1); // newest is under 5 min old
    hide("visible");
    await vi.advanceTimersByTimeAsync(5 * MIN);
    hide("hidden");
    expect(versions(store)).toHaveLength(2);
  });

  it("notes this user as an editor of the next version", async () => {
    const { store, h } = await mk();
    store.put([sticky("shape:aaaaaa01")]);
    await Promise.resolve();
    expect(store.doc.getMap(VERSIONS_MAP).get("e:user-a")).toMatchObject({ by: ana });
    expect(h.save("Kickoff").ok).toBe(true);
    expect(versions(store)[0]).toMatchObject({ name: "Kickoff", kind: "manual", editors: [ana] });
    expect(store.doc.getMap(VERSIONS_MAP).has("e:user-a")).toBe(false);
  });

  it("ignores remote edits", async () => {
    const { store } = await mk();
    const peer = new Y.Doc();
    const tmp = new BoardStore("peer", { persist: false, doc: peer });
    tmp.put([sticky("shape:aaaaaa01")]);
    Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(peer), "remote");
    tmp.destroy();
    await vi.advanceTimersByTimeAsync(AUTO_VERSION_INTERVAL_MS + AUTO_JITTER_MAX_MS);
    expect(versions(store)).toHaveLength(0);
    expect(store.doc.getMap(VERSIONS_MAP).has("e:user-a")).toBe(false);
  });
});

describe("VersionHistory restore", () => {
  it("saves before, restores as one undo step, then saves the result", async () => {
    const { store, h } = await mk();
    store.put([sticky("shape:aaaaaa01"), sticky("shape:aaaaaa02")]);
    const saved = h.save("Start");
    if (!saved.ok) throw new Error("save failed");
    vi.setSystemTime(T0 + MIN);
    store.update("shape:aaaaaa01", { x: 50 });
    store.delete(["shape:aaaaaa02"]);
    store.put([sticky("shape:aaaaaa03")]);
    const undoBefore = store.undoManager.undoStack.length;
    const r = h.restore(saved.header.id);
    expect(r).toMatchObject({ ok: true, added: 1, updated: 1, removed: 1, savedBefore: true });
    expect(store.undoManager.undoStack.length).toBe(undoBefore + 1);
    expect([...store.all()].map((x) => x.id).sort()).toEqual(["shape:aaaaaa01", "shape:aaaaaa02"]);
    const list = versions(store);
    expect(list.map((v) => v.kind)).toEqual(["restore", "before-restore", "manual"]);
    expect(list[0]!.from).toEqual({ id: saved.header.id, at: saved.header.at, name: "Start" });
    expect(list[1]!.counts.records).toBe(2);
    expect(list[1]!.at).toBeLessThan(list[0]!.at);
    // Undo brings back the pre-restore board; the versions stay.
    store.undo();
    expect(store.getShape("shape:aaaaaa01")?.x).toBe(50);
    expect(versions(store)).toHaveLength(3);
  });

  it("writes nothing when the board already matches", async () => {
    const { store, h } = await mk();
    store.put([sticky("shape:aaaaaa01")]);
    const saved = h.save("Same");
    if (!saved.ok) throw new Error("save failed");
    const undo = store.undoManager.undoStack.length;
    expect(h.restore(saved.header.id)).toMatchObject({ ok: false, reason: "same" });
    expect(versions(store)).toHaveLength(1);
    expect(store.undoManager.undoStack.length).toBe(undo);
  });

  it("reports an unreadable version without changing the board", async () => {
    const { store, h } = await mk();
    store.put([sticky("shape:aaaaaa01")]);
    expect(h.restore("missing01")).toMatchObject({ ok: false, reason: "unreadable" });
    expect(store.size).toBe(1);
  });

  it("refreshes the list when versions change", async () => {
    const { h } = await mk();
    const seen = vi.fn();
    h.subscribe(seen);
    h.save("One");
    expect(seen).toHaveBeenCalled();
    expect(h.getList()[0]!.name).toBe("One");
    expect(h.rename(h.getList()[0]!.id, "").ok).toBe(true);
    expect(h.getList()[0]!.name).toBeUndefined();
  });
});

describe("partialPlan (live preview of the current version)", () => {
  it("follows only the changed ids, and matches a full re-diff", async () => {
    const live = new BoardStore("test-live", { persist: false });
    const preview = new BoardStore("test-preview", { persist: false });
    cleanups.push(() => {
      live.destroy();
      preview.destroy();
    });
    live.put([sticky("shape:aaaaaa01"), sticky("shape:aaaaaa02"), sticky("shape:aaaaaa03")]);
    preview.restore(partialPlan(live, preview, [...live.all()].map((r) => r.id)));
    expect([...preview.all()]).toEqual([...live.all()]);

    const changed = new Set<string>();
    live.subscribe((c) => {
      for (const set of [c.added, c.updated, c.removed]) for (const id of set) changed.add(id);
    });
    live.update("shape:aaaaaa01", { x: 50 });
    live.delete(["shape:aaaaaa02"]);
    live.put([sticky("shape:aaaaaa04")]);
    live.setName("Renamed");
    // A record the preview has but nobody touched: left alone, not re-diffed.
    preview.update("shape:aaaaaa03", { x: 7 });

    const plan = partialPlan(live, preview, changed);
    expect(plan).toMatchObject({ added: 1, updated: 1, removed: 1, deletes: ["shape:aaaaaa02"] });
    expect(plan.puts.map((r) => r.id).sort()).toEqual(["shape:aaaaaa01", "shape:aaaaaa04"]);
    expect(plan.meta?.name).toBe("Renamed");
    preview.restore(plan);
    expect(preview.getShape("shape:aaaaaa03")?.x).toBe(7);
    preview.update("shape:aaaaaa03", { x: 0 });
    const ids = (s: BoardStore) => [...s.all()].map((r) => r.id).sort();
    expect(ids(preview)).toEqual(ids(live));
    for (const r of live.all()) expect(preview.get(r.id)).toEqual(r);
    expect(preview.getName()).toBe("Renamed");
  });
});
