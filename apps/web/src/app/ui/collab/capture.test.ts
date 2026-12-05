import { afterEach, describe, expect, it, vi } from "vitest";
import { audioPlan, captureFileName, readSound, writeSound } from "./capture";

describe("audioPlan", () => {
  it("asks for nothing when sound is off", () => {
    expect(audioPlan({ sound: false, mic: true })).toEqual({ display: false, mic: false });
    expect(audioPlan({ sound: false, mic: false })).toEqual({ display: false, mic: false });
  });
  it("asks for tab audio, and the mic if wanted, when sound is on", () => {
    expect(audioPlan({ sound: true, mic: true })).toEqual({ display: true, mic: true });
    expect(audioPlan({ sound: true, mic: false })).toEqual({ display: true, mic: false });
  });
});

describe("captureFileName", () => {
  const d = new Date(2026, 0, 5, 9, 7, 3);
  it("pads the stamp and adds seconds only for screenshots", () => {
    expect(captureFileName("Plan", "recording", d, "webm")).toBe("Plan-recording-2026-01-05-0907.webm");
    expect(captureFileName("Plan", "screenshot", d, "png")).toBe("Plan-screenshot-2026-01-05-090703.png");
  });
  it("strips unsafe characters and falls back to board", () => {
    expect(captureFileName("a/b:c", "screenshot", d, "png")).toBe("abc-screenshot-2026-01-05-090703.png");
    expect(captureFileName("///", "recording", d, "mp4")).toBe("board-recording-2026-01-05-0907.mp4");
  });
});

describe("sound preference", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });
  it("defaults to on and round-trips", () => {
    expect(readSound()).toBe(true);
    writeSound(false);
    expect(readSound()).toBe(false);
    writeSound(true);
    expect(readSound()).toBe(true);
  });
  it("survives blocked storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => writeSound(false)).not.toThrow();
    expect(readSound()).toBe(true);
  });
});
