import { describe, expect, it } from "vitest";
import { starBoard, touchBoard } from "@open-board/schema";
import { LIBRARY_KEY, LocalLibrary } from "./library";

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
