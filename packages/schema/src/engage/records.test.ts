import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createShapeId, parseRecord, MAX_RESULTS_BYTES } from "../index";
import { registerKind } from "./registry";
import { testKind } from "./testkind";

let un = () => {};
beforeAll(() => {
  un = registerKind(testKind);
});
afterAll(() => un());

const base = () => ({ id: createShapeId(), parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {} });
const activity = (def: unknown, extra: Record<string, unknown> = {}) =>
  parseRecord({ ...base(), type: "activity", props: { w: 480, h: 360, def }, ...extra });
const def = { kind: "test", title: "Q" };
const snap = { session: "s1", rev: 0, state: "open", hidden: false, respondents: 1, data: { counts: [1, 0, 0] } };

describe("activity and joincard records", () => {
  it("activity parses with and without results", () => {
    expect(activity(def)).not.toBeNull();
    expect(activity(def, { results: null })).not.toBeNull();
    expect(activity(def, { results: snap })).toMatchObject({ results: snap });
  });
  it("rejects oversized results; keeps wrong-shaped data", () => {
    expect(activity(def, { results: { ...snap, data: "x".repeat(MAX_RESULTS_BYTES + 1) } })).toBeNull();
    expect(activity(def, { results: { ...snap, data: { nope: true } } })).not.toBeNull();
  });
  it("unknown kind kept; known kind with bad def rejected", () => {
    expect(activity({ kind: "future", whatever: 1 })).not.toBeNull();
    expect(activity({ kind: "test", title: "" })).toBeNull();
    expect(activity("nope")).toBeNull();
  });
  it("joincard", () => {
    expect(parseRecord({ ...base(), type: "joincard", props: { w: 360, h: 420, hideQr: false } })).not.toBeNull();
    expect(parseRecord({ ...base(), type: "joincard", props: { w: 360, h: 420 } })).toBeNull();
  });
});
