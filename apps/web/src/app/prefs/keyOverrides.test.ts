import { afterEach, describe, expect, it } from "vitest";
import { KEY_OVERRIDES_VERSION } from "@open-board/schema/keymap";
import { effectiveBinding, kbd, keyOverrides, setKeyOverrides } from "../engine/keymap";
import { setPlatformForTests } from "../engine/platform";
import { KEYS_KEY, KeyOverridesStore, parseKeyOverrides } from "./keyOverrides";

class MemStorage {
  data = new Map<string, string>();
  fail = false;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.fail) throw new Error("quota");
    this.data.set(k, v);
  }
  removeItem(k: string) {
    if (this.fail) throw new Error("blocked");
    this.data.delete(k);
  }
}

const stores: KeyOverridesStore[] = [];
function mk(saved?: unknown) {
  const mem = new MemStorage();
  if (saved !== undefined) mem.data.set(KEYS_KEY, typeof saved === "string" ? saved : JSON.stringify(saved));
  const s = new KeyOverridesStore(mem);
  stores.push(s);
  return { s, mem };
}
const saved = (mem: MemStorage) => JSON.parse(mem.data.get(KEYS_KEY) ?? "null");

afterEach(() => {
  for (const s of stores.splice(0)) s.destroy();
  setKeyOverrides({});
  setPlatformForTests(null);
});

describe("parseKeyOverrides", () => {
  it("bad JSON, wrong version or bad shape gives none", () => {
    expect(parseKeyOverrides("{nope")).toEqual({});
    expect(parseKeyOverrides(JSON.stringify({ v: 99, keys: { "tool.hand": ["k"] } }))).toEqual({});
    expect(parseKeyOverrides(JSON.stringify({ v: KEY_OVERRIDES_VERSION, keys: ["x"] }))).toEqual({});
    expect(parseKeyOverrides(null)).toEqual({});
  });
  it("cleans the saved keys", () => {
    const raw = JSON.stringify({ v: KEY_OVERRIDES_VERSION, keys: { "tool.hand": ["k"], "edit.escape": ["q"], nope: ["z"] } });
    expect(parseKeyOverrides(raw)).toEqual({ "tool.hand": ["k"] });
  });
});

describe("KeyOverridesStore", () => {
  it("loads saved keys into the keymap", () => {
    setPlatformForTests("other");
    const { s } = mk({ v: KEY_OVERRIDES_VERSION, keys: { "tool.hand": ["k"] } });
    expect(s.get()).toEqual({ "tool.hand": ["k"] });
    expect(kbd("tool.hand")).toBe("K");
  });

  it("bad saved data loads as defaults", () => {
    const { s } = mk("not json");
    expect(s.count()).toBe(0);
    expect(keyOverrides()).toEqual({});
  });

  it("rebind saves one key and notifies", () => {
    setPlatformForTests("other");
    const { s, mem } = mk();
    let n = 0;
    s.subscribe(() => n++);
    s.rebind("tool.hand", "k");
    expect(n).toBe(1);
    expect(saved(mem)).toEqual({ v: KEY_OVERRIDES_VERSION, keys: { "tool.hand": ["k"] } });
    expect(s.count()).toBe(1);
  });

  it("replace takes the key from the other action; none left means not set", () => {
    setPlatformForTests("other");
    const { s } = mk();
    s.rebind("tool.hand", "mod+d", ["edit.duplicate"]);
    expect(s.get()).toEqual({ "tool.hand": ["mod+d"], "edit.duplicate": [] });
    expect(kbd("edit.duplicate")).toBeUndefined();
  });

  it("a key equal to the default is not stored", () => {
    setPlatformForTests("other");
    const { s, mem } = mk();
    s.rebind("tool.hand", "h");
    expect(s.count()).toBe(0);
    expect(mem.data.has(KEYS_KEY)).toBe(false);
  });

  it("reset one and reset all", () => {
    setPlatformForTests("other");
    const { s, mem } = mk();
    s.rebind("tool.hand", "k");
    s.rebind("edit.duplicate", "mod+shift+k");
    s.reset("tool.hand");
    expect(s.get()).toEqual({ "edit.duplicate": ["mod+shift+k"] });
    s.resetAll();
    expect(s.count()).toBe(0);
    expect(mem.data.has(KEYS_KEY)).toBe(false);
    expect(effectiveBinding("tool.hand").keys).toEqual(["h"]);
  });

  it("reset that takes back a default key removes it from the custom one", () => {
    setPlatformForTests("other");
    const { s } = mk();
    s.rebind("tool.hand", "k");
    s.rebind("edit.duplicate", "h");
    s.reset("tool.hand", ["edit.duplicate"]);
    expect(s.get()).toEqual({ "edit.duplicate": [] });
  });

  it("reset checks every default key for clashes, not just the first", () => {
    setPlatformForTests("other");
    const { s } = mk();
    s.rebind("view.zoom100", "mod+9");
    s.rebind("tool.hand", "shift+0"); // the second default of Zoom to 100%
    expect(s.resetConflicts("view.zoom100").map((c) => c.id)).toEqual(["tool.hand"]);
    s.reset("view.zoom100", ["tool.hand"]);
    expect(s.get()).toEqual({ "tool.hand": [] });
  });

  it("a storage failure keeps the change for this session", () => {
    setPlatformForTests("other");
    const { s, mem } = mk();
    mem.fail = true;
    expect(() => s.rebind("tool.hand", "k")).not.toThrow();
    expect(kbd("tool.hand")).toBe("K");
  });

  it("another tab's change is picked up", () => {
    setPlatformForTests("other");
    const { s } = mk();
    let n = 0;
    s.subscribe(() => n++);
    const value = JSON.stringify({ v: KEY_OVERRIDES_VERSION, keys: { "tool.hand": ["k"] } });
    window.dispatchEvent(new StorageEvent("storage", { key: KEYS_KEY, newValue: value }));
    expect(s.get()).toEqual({ "tool.hand": ["k"] });
    expect(n).toBe(1);
    window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "x" }));
    expect(n).toBe(1);
  });
});
