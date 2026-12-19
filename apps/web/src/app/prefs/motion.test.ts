import { afterEach, describe, expect, it, vi } from "vitest";
import { PrefsStore } from "./prefs";
import { motionOff, onMotionChange } from "./motion";

type Listener = () => void;
function fakeMedia(matches: boolean) {
  const ls = new Set<Listener>();
  const mq = {
    matches,
    addEventListener: (_: string, l: Listener) => void ls.add(l),
    removeEventListener: (_: string, l: Listener) => void ls.delete(l),
    fire: () => ls.forEach((l) => l()),
    ls,
  };
  vi.stubGlobal("matchMedia", () => mq);
  return mq;
}

afterEach(() => vi.unstubAllGlobals());

describe("motion", () => {
  it("off by default", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(motionOff(new PrefsStore(null))).toBe(false);
  });

  it("pref turns it off", () => {
    const p = new PrefsStore(null);
    p.set({ reducedMotion: true });
    expect(motionOff(p)).toBe(true);
  });

  it("follows the OS setting", () => {
    fakeMedia(true);
    expect(motionOff(new PrefsStore(null))).toBe(true);
  });

  it("survives a throwing matchMedia", () => {
    vi.stubGlobal("matchMedia", () => {
      throw new Error("no");
    });
    expect(motionOff(new PrefsStore(null))).toBe(false);
  });

  it("onMotionChange fires only when reducedMotion flips", () => {
    vi.stubGlobal("matchMedia", undefined);
    const p = new PrefsStore(null);
    const fn = vi.fn();
    onMotionChange(fn, p);
    p.set({ grid: !p.get().grid });
    expect(fn).not.toHaveBeenCalled();
    p.set({ reducedMotion: !p.get().reducedMotion });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("fires on media change", () => {
    const mq = fakeMedia(false);
    const fn = vi.fn();
    onMotionChange(fn, new PrefsStore(null));
    mq.fire();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("unsubscribe removes both", () => {
    const mq = fakeMedia(false);
    const p = new PrefsStore(null);
    const fn = vi.fn();
    const off = onMotionChange(fn, p);
    off();
    mq.fire();
    p.set({ reducedMotion: !p.get().reducedMotion });
    expect(fn).not.toHaveBeenCalled();
    expect(mq.ls.size).toBe(0);
  });
});
