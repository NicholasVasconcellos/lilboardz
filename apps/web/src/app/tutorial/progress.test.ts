import { describe, expect, it } from "vitest";
import { normalizeProgress, parseProgress, TUTORIAL_KEY, TutorialProgressStore } from "./progress";

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("tutorial progress", () => {
  it("parses garbage to defaults", () => {
    for (const raw of [null, "", "{", "[]", "42", '{"done":"x"}']) expect(parseProgress(raw)).toEqual({ v: 1, seen: false, done: [] });
  });

  it("drops ill-formed ids, keeps unknown valid ids, dedupes", () => {
    expect(normalizeProgress({ seen: true, done: ["move-around", "move-around", "<b>", 3, "future-lesson", "A"] }))
      .toEqual({ v: 1, seen: true, done: ["move-around", "future-lesson"] });
    expect(normalizeProgress({ done: Array.from({ length: 100 }, (_, i) => `l${i}`) }).done).toHaveLength(64);
  });

  it("saves to its key and survives blocked storage", () => {
    const s = mem();
    const p = new TutorialProgressStore(s);
    p.markSeen();
    p.markDone("style");
    expect(JSON.parse(s.m.get(TUTORIAL_KEY)!)).toEqual({ v: 1, seen: true, done: ["style"] });
    const blocked = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
    const q = new TutorialProgressStore(blocked);
    expect(() => q.markDone("style")).not.toThrow();
    expect(q.get().done).toEqual(["style"]);
  });

  it("reset clears done but keeps seen", () => {
    const p = new TutorialProgressStore(mem());
    p.markSeen();
    p.markDone("style");
    p.reset();
    expect(p.get()).toEqual({ v: 1, seen: true, done: [] });
  });
});
