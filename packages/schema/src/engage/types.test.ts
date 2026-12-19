import { describe, expect, it } from "vitest";
import { ActivitySnapshot, EngageAwareness, EngageLink, EngageSession, PublishedActivity, ResponseEnvelope, StoredSnapshot } from "./types";
import { MAX_RESULTS_BYTES } from "./constants";

const by = { key: "u1", name: "Ana", color: "#112233" };
const ok = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) => s.safeParse(v).success;

describe("engage types", () => {
  it("ResponseEnvelope", () => {
    expect(ok(ResponseEnvelope, { rev: 0, at: 1, data: { pick: 1 } })).toBe(true);
    expect(ok(ResponseEnvelope, { rev: 0, at: 1, name: "Bo", color: "#aabbcc", data: 1 })).toBe(true);
    expect(ok(ResponseEnvelope, { rev: -1, at: 1, data: 1 })).toBe(false);
    expect(ok(ResponseEnvelope, { rev: 0.5, at: 1, data: 1 })).toBe(false);
    expect(ok(ResponseEnvelope, { rev: 0, at: 1, name: "x".repeat(33), data: 1 })).toBe(false);
    expect(ok(ResponseEnvelope, { rev: 0, at: 1, color: "red", data: 1 })).toBe(false);
  });
  it("EngageSession", () => {
    const s = { id: "s1", title: "T", by, startedAt: 1, endedAt: null, current: null };
    expect(EngageSession.parse(s).reactions).toBe(true);
    expect(ok(EngageSession, { ...s, id: "a|b" })).toBe(false);
    expect(ok(EngageSession, { ...s, current: "nope" })).toBe(false);
    expect(ok(EngageSession, { ...s, current: "shape:abcdef12" })).toBe(true);
  });
  it("PublishedActivity", () => {
    const p = { def: { kind: "x" }, state: "open", openedAt: 1, closedAt: null, hideResults: false, revision: 0 };
    expect(PublishedActivity.parse(p).revealed).toBe(false);
    expect(ok(PublishedActivity, { ...p, state: "paused" })).toBe(false);
    expect(ok(PublishedActivity, { ...p, revision: 2_000_000 })).toBe(false);
  });
  it("ActivitySnapshot and size cap", () => {
    const s = { session: "s1", rev: 0, state: "open", hidden: false, respondents: 3, data: { a: 1 } };
    expect(ok(ActivitySnapshot, s)).toBe(true);
    expect(ok(ActivitySnapshot, { ...s, respondents: 201 })).toBe(false);
    expect(ok(StoredSnapshot, { ...s, data: "x".repeat(MAX_RESULTS_BYTES + 1) })).toBe(false);
  });
  it("EngageLink", () => {
    const l = { engageId: "A".repeat(22), sessionId: "s1", by, startedAt: 1 };
    expect(ok(EngageLink, l)).toBe(true);
    expect(ok(EngageLink, { ...l, engageId: "short" })).toBe(false);
    expect(ok(EngageLink, { ...l, engageId: "A".repeat(21) + "-" })).toBe(false);
  });
  it("EngageAwareness", () => {
    expect(ok(EngageAwareness, { r: "p", k: "abc" })).toBe(true);
    expect(ok(EngageAwareness, { r: "x", k: "abc" })).toBe(false);
  });
});
