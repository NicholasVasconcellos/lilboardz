import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { MAX_DEF_BYTES } from "./constants";
import { getKind, isStorableDef, listKinds, parseDef, parseResults, registerKind, type ActivityKind } from "./registry";
import { testKind } from "./testkind";

let un: Array<() => void> = [];
afterEach(() => {
  un.forEach((f) => f());
  un = [];
});

describe("registry", () => {
  it("registers and unregisters; duplicate and bad names throw", () => {
    un.push(registerKind(testKind));
    expect(getKind("test")).toBe(testKind);
    expect(listKinds()).toContain(testKind);
    expect(() => registerKind(testKind)).toThrow(/already/);
    expect(() => registerKind({ ...testKind, kind: "Bad-Kind" } as ActivityKind)).toThrow(/bad kind/);
    un.pop()!();
    expect(getKind("test")).toBeUndefined();
  });

  it("parseDef applies defaults and rejects bad defs", () => {
    un.push(registerKind(testKind));
    expect(parseDef({ kind: "test", title: "Q" })).toEqual({ kind: "test", title: "Q", anonymous: true, hideResults: false, presenterCanAnswer: false });
    expect(parseDef({ kind: "nope", title: "Q" })).toBeNull();
    expect(parseDef({ kind: "test", title: "" })).toBeNull();
    expect(parseDef({ kind: "test", title: "x".repeat(201) })).toBeNull();
    expect(parseDef({ kind: "test", title: "Q", pad: "x".repeat(MAX_DEF_BYTES) })).toBeNull();
    expect(parseDef(null)).toBeNull();
    expect(parseDef([1])).toBeNull();
  });

  it("isStorableDef keeps unknown kinds within the size cap", () => {
    un.push(registerKind(testKind));
    expect(isStorableDef({ kind: "test", title: "Q" })).toBe(true);
    expect(isStorableDef({ kind: "test", title: "" })).toBe(false);
    expect(isStorableDef({ kind: "future", anything: [1, 2] })).toBe(true);
    expect(isStorableDef({ kind: "future", pad: "x".repeat(MAX_DEF_BYTES) })).toBe(false);
    expect(isStorableDef({ kind: "BAD" })).toBe(false);
    expect(isStorableDef("test")).toBe(false);
    expect(isStorableDef(null)).toBe(false);
  });

  it("parseResults", () => {
    un.push(registerKind(testKind));
    const def = { kind: "test", title: "Q" };
    expect(parseResults(def, { counts: [1, 0, 2] })).toEqual({ counts: [1, 0, 2] });
    expect(parseResults(def, { counts: [1] })).toBeNull();
    expect(parseResults({ kind: "future" }, { counts: [1, 0, 2] })).toBeNull();
    expect(parseResults(def, null)).toBeNull();
  });

  it("optional hooks are optional", () => {
    const k: ActivityKind = { ...testKind, kind: "plain", def: testKind.def as z.ZodType<any> };
    expect(k.toPublic).toBeUndefined();
    expect(k.kindAction).toBeUndefined();
  });
});
