import { describe, expect, it } from "vitest";
import { compareIndex, isValidIndex, keyBetween, keysBetween } from "./fractional";

describe("fractional index", () => {
  it("starts at a0 and orders keys", () => {
    expect(keyBetween(null, null)).toBe("a0");
    const a = keyBetween(null, null);
    const b = keyBetween(a, null);
    const c = keyBetween(null, a);
    expect(c < a && a < b).toBe(true);
  });

  it("generates keys between neighbors", () => {
    const a = "a0";
    const b = "a1";
    const m = keyBetween(a, b);
    expect(a < m && m < b).toBe(true);
    expect(isValidIndex(m)).toBe(true);
  });

  it("stays short when appending many times", () => {
    let k: string | null = null;
    for (let i = 0; i < 5000; i++) k = keyBetween(k, null);
    expect(k!.length).toBeLessThan(8);
  });

  it("stays valid when inserting repeatedly at the front", () => {
    let k: string | null = "a0";
    const seen: string[] = [];
    for (let i = 0; i < 500; i++) {
      k = keyBetween(null, k);
      seen.push(k);
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]! < seen[i - 1]!).toBe(true);
    expect(seen.every(isValidIndex)).toBe(true);
  });

  it("bisects repeatedly without collisions", () => {
    let lo = "a0";
    const hi = "a1";
    for (let i = 0; i < 200; i++) {
      const m = keyBetween(lo, hi);
      expect(lo < m && m < hi).toBe(true);
      lo = m;
    }
  });

  it("makes n sorted keys between bounds", () => {
    for (const [a, b] of [[null, null], ["a0", null], [null, "a0"], ["a0", "a5"]] as const) {
      const keys = keysBetween(a, b, 25);
      expect(keys).toHaveLength(25);
      const sorted = [...keys].sort(compareIndex);
      expect(keys).toEqual(sorted);
      expect(new Set(keys).size).toBe(25);
      if (a) expect(keys[0]! > a).toBe(true);
      if (b) expect(keys[24]! < b).toBe(true);
    }
  });

  it("rejects invalid keys", () => {
    expect(isValidIndex("a0")).toBe(true);
    expect(isValidIndex("a10")).toBe(false); // trailing zero in fraction
    expect(isValidIndex("!")).toBe(false);
    expect(isValidIndex("")).toBe(false);
    expect(() => keyBetween("a1", "a0")).toThrow();
  });
});
