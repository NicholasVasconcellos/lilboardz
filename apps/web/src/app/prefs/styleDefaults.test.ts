import { describe, expect, it } from "vitest";
import { STYLE_DEFAULTS_KEY, StyleDefaultsStore } from "./styleDefaults";

const mem = (init?: string) => {
  const m = new Map<string, string>();
  if (init !== undefined) m.set(STYLE_DEFAULTS_KEY, init);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("StyleDefaultsStore", () => {
  it("reads bad data as empty", () => {
    expect(new StyleDefaultsStore(mem("{nope")).get()).toEqual({});
    expect(new StyleDefaultsStore(mem(JSON.stringify({ sticky: { color: "nope", w: 300 } }))).get()).toEqual({ sticky: { w: 300 } });
  });

  it("persists, reloads and only fires on change", () => {
    const s = mem();
    const a = new StyleDefaultsStore(s);
    let calls = 0;
    a.subscribe(() => calls++);
    const before = a.get();
    expect(a.get()).toBe(before);
    a.set({ arrow: { kind: "elbow" }, sticky: { color: "pink" } });
    a.set({ arrow: { kind: "elbow" } });
    expect(calls).toBe(1);
    expect(new StyleDefaultsStore(s).get()).toEqual({ arrow: { kind: "elbow" }, sticky: { color: "pink" } });
    expect(a.has("arrow")).toBe(true);
    expect(a.has("geo")).toBe(false);
  });

  it("clears keys, types and everything", () => {
    const a = new StyleDefaultsStore(mem());
    a.set({ arrow: { kind: "elbow", color: "red" }, sticky: { color: "pink" } });
    a.set({ arrow: { color: null } });
    expect(a.get()).toEqual({ arrow: { kind: "elbow" }, sticky: { color: "pink" } });
    a.reset("arrow");
    expect(a.get()).toEqual({ sticky: { color: "pink" } });
    a.reset();
    expect(a.get()).toEqual({});
    expect(a.has()).toBe(false);
  });

  it("rejects invalid input", () => {
    const a = new StyleDefaultsStore(mem());
    expect(() => a.set({ sticky: { color: "evil" } })).toThrow();
  });

  it("survives blocked storage", () => {
    const blocked = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
    const a = new StyleDefaultsStore(blocked);
    expect(a.get()).toEqual({});
    a.set({ draw: { size: "l" } });
    expect(a.get()).toEqual({ draw: { size: "l" } });
  });

  it("picks up another tab's changes from storage events", () => {
    const s = mem();
    const events = new EventTarget();
    const a = new StyleDefaultsStore(s, events);
    const b = new StyleDefaultsStore(s, null);
    let calls = 0;
    a.subscribe(() => calls++);
    b.set({ sticky: { color: "pink" } });
    expect(a.get()).toEqual({});
    events.dispatchEvent(Object.assign(new Event("storage"), { key: "other" }));
    expect(calls).toBe(0);
    events.dispatchEvent(Object.assign(new Event("storage"), { key: STYLE_DEFAULTS_KEY }));
    expect(a.get()).toEqual({ sticky: { color: "pink" } });
    expect(calls).toBe(1);
    events.dispatchEvent(Object.assign(new Event("storage"), { key: STYLE_DEFAULTS_KEY }));
    expect(calls).toBe(1);
    s.m.delete(STYLE_DEFAULTS_KEY);
    events.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
    expect(a.get()).toEqual({});
    expect(calls).toBe(2);
  });
});
