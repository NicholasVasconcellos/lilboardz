import { describe, expect, it } from "vitest";
import { diff, mapOffset, merge3, pickBase } from "./textMerge";

const applyAll = (a: string, b: string) => {
  let out = "";
  let pos = 0;
  for (const h of diff(a, b)) {
    out += a.slice(pos, h.start) + h.text;
    pos = h.end;
  }
  return out + a.slice(pos);
};

describe("diff", () => {
  it.each([
    ["", "abc"], ["abc", ""], ["hello world", "hello brave world"], ["kitten", "sitting"],
    ["the quick brown fox", "a quick red fox jumps"], ["aaaa", "aaaaaa"], ["abcabba", "cbabac"],
  ])("rebuilds %j -> %j", (a, b) => {
    expect(applyAll(a, b)).toBe(b);
  });
  it("keeps separate edits separate", () => {
    expect(diff("one two three", "ONE two three!")).toEqual([
      { start: 0, end: 3, text: "ONE" },
      { start: 13, end: 13, text: "!" },
    ]);
  });
  it("falls back on huge edits", () => {
    const a = "x".repeat(5000);
    const b = "y".repeat(5000);
    expect(applyAll(a, b)).toBe(b);
  });
});

describe("merge3", () => {
  it("takes the side that changed", () => {
    expect(merge3("a", "a", "ab")).toBe("ab");
    expect(merge3("a", "ab", "a")).toBe("ab");
    expect(merge3("a", "ab", "ab")).toBe("ab");
  });
  it("keeps edits to different parts", () => {
    expect(merge3("hello world", "Hello world", "hello world!")).toBe("Hello world!");
    expect(merge3("one two three", "one 2 three", "1 two three 3")).toBe("1 2 three 3");
  });
  it("keeps both inserts at the same spot", () => {
    expect(merge3("ab", "aXb", "aYb")).toBe("aXYb");
  });
  it("doesn't duplicate when one side contains the other", () => {
    expect(merge3("hello", "helloXYZ", "helloXY")).toBe("helloXYZ");
  });
  it("survives a remote delete of everything", () => {
    expect(merge3("abc", "abcd", "")).toBe("d");
  });
});

describe("mapOffset", () => {
  it("shifts the caret past remote text before it", () => {
    expect(mapOffset("world", "hello world", 3)).toBe(9);
    expect(mapOffset("hello", "hello there", 5)).toBe(5);
    expect(mapOffset("abcdef", "abXf", 4)).toBe(3);
  });
});

describe("pickBase", () => {
  it("picks the seen version closest to the remote one", () => {
    const seen = ["hello from A", "hello from A and B"];
    expect(pickBase(seen, "hello from A Hi! and B")).toBe("hello from A and B");
    expect(merge3(pickBase(seen, "hello from A Hi! and B"), "hello from A and B!", "hello from A Hi! and B")).toBe(
      "hello from A Hi! and B!",
    );
    expect(pickBase(["a", "ab", "abc"], "ab")).toBe("ab");
    expect(pickBase([], "x")).toBe("");
  });
});
