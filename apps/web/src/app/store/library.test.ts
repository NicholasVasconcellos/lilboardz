import { describe, expect, it } from "vitest";
import { starBoard, touchBoard } from "@open-board/schema";
import { LEGACY_RECENT_KEY, LIBRARY_KEY, LocalLibrary, migrateRecent } from "./library";

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("LocalLibrary", () => {
  it("persists updates and notifies", () => {
    const s = memStorage();
    const a = new LocalLibrary(s);
    let calls = 0;
    a.subscribe(() => calls++);
    a.update((l) => starBoard(touchBoard(l, "board1", { name: "Plan" }), "board1", true));
    expect(calls).toBe(1);
    expect(new LocalLibrary(s).get().boards[0]).toMatchObject({ id: "board1", name: "Plan", starred: true });
  });

  it("re-reads storage before writing so another tab's change isn't lost", () => {
    const s = memStorage();
    const a = new LocalLibrary(s);
    const b = new LocalLibrary(s);
    a.update((l) => touchBoard(l, "one"));
    b.update((l) => touchBoard(l, "two"));
    expect(new LocalLibrary(s).get().boards.map((x) => x.id).sort()).toEqual(["one", "two"]);
  });

  it("ignores corrupt storage", () => {
    const s = memStorage();
    s.m.set(LIBRARY_KEY, "{not json");
    expect(new LocalLibrary(s).get().boards).toEqual([]);
  });
});

describe("legacy recent list migration", () => {
  it("folds ob:recent into the library once and removes it", () => {
    const s = memStorage();
    const removed: string[] = [];
    const st = { ...s, removeItem: (k: string) => { removed.push(k); s.m.delete(k); } };
    s.m.set(LEGACY_RECENT_KEY, JSON.stringify([
      { id: "AbCdEfGhIjKlMnOpQrStUv", name: "Old board", icon: "🚀", at: 5 },
      { id: "javascript:alert(1)", name: "x", at: 9 },
      "junk",
    ]));
    const lib = new LocalLibrary(st);
    expect(lib.get().boards).toMatchObject([{ id: "AbCdEfGhIjKlMnOpQrStUv", name: "Old board", icon: "rocket", openedAt: 5 }]);
    expect(removed).toEqual([LEGACY_RECENT_KEY]);
    expect(migrateRecent(lib.get(), "not json")).toBe(lib.get());
  });
});
