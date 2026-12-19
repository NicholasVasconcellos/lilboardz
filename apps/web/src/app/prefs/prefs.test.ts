import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, PREFS_KEY, PrefsStore, parsePrefs } from "./prefs";
import { WheelDetector, wheelAction, type WheelLike } from "./wheel";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("prefs", () => {
  it("falls back to defaults on bad data", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{nope")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ input: "joystick", grid: "yes", snapping: false }))).toEqual({ ...DEFAULT_PREFS, snapping: false });
  });

  it("persists and reloads", () => {
    const s = mem();
    const a = new PrefsStore(s);
    let calls = 0;
    a.subscribe(() => calls++);
    a.set({ input: "trackpad", highContrast: true });
    a.set({ input: "trackpad" }); // no change, no event
    expect(calls).toBe(1);
    expect(JSON.parse(s.m.get(PREFS_KEY)!)).toMatchObject({ input: "trackpad", highContrast: true });
    expect(new PrefsStore(s).get()).toMatchObject({ input: "trackpad", highContrast: true });
  });

  it("auto uses the detected device; a fixed choice wins", () => {
    const p = new PrefsStore(mem());
    p.setDetected("trackpad");
    expect(p.device()).toBe("trackpad");
    p.set({ input: "mouse" });
    expect(p.device()).toBe("mouse");
  });

  it("works without storage", () => {
    const p = new PrefsStore(null);
    p.set({ grid: false });
    expect(p.get().grid).toBe(false);
  });
});

const w = (o: Partial<WheelLike>): WheelLike => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, ...o });

describe("wheel", () => {
  it("detects mouse notches and trackpad scrolls", () => {
    const d = new WheelDetector();
    expect(d.feed(w({ deltaY: 4.5 }), 0)).toBe("trackpad");
    // Momentum: big vertical step in the same stream stays trackpad.
    expect(d.feed(w({ deltaY: 120 }), 50)).toBe("trackpad");
    // A fresh stream of big steps is a mouse.
    expect(d.feed(w({ deltaY: 100 }), 1000)).toBe("mouse");
    expect(d.feed(w({ deltaX: 3, deltaY: 2 }), 2000)).toBe("trackpad");
    expect(d.feed(w({ deltaY: 3, deltaMode: 1 }), 3000)).toBe("mouse");
  });

  it("mouse: wheel zooms, shift pans sideways", () => {
    expect(wheelAction(w({ deltaY: 100 }), "mouse")).toEqual({ kind: "zoom", deltaY: 100 });
    expect(wheelAction(w({ deltaY: 100, shiftKey: true }), "mouse")).toEqual({ kind: "pan", dx: 100, dy: 0 });
  });

  it("trackpad: scroll pans, pinch zooms", () => {
    expect(wheelAction(w({ deltaX: 5, deltaY: 7 }), "trackpad")).toEqual({ kind: "pan", dx: 5, dy: 7 });
    expect(wheelAction(w({ deltaY: 3, ctrlKey: true }), "trackpad")).toEqual({ kind: "zoom", deltaY: 3 });
    expect(wheelAction(w({ deltaY: 2, deltaMode: 1 }), "trackpad", 16)).toEqual({ kind: "pan", dx: 0, dy: 32 });
  });
});
