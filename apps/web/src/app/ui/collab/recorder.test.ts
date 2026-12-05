import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenRecorder } from "./recorder";

function fakeStream() {
  const track = { stop: vi.fn(), addEventListener: vi.fn() };
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] } as unknown as MediaStream };
}

const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
afterEach(() => {
  if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia);
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices;
});

function mockDisplay() {
  let resolve!: (s: MediaStream) => void;
  const getDisplayMedia = vi.fn(() => new Promise<MediaStream>((r) => (resolve = r)));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia, getUserMedia: vi.fn() } });
  return { getDisplayMedia, resolve: (s: MediaStream) => resolve(s) };
}

describe("ScreenRecorder", () => {
  it("stops the captured tracks when destroyed while the screen picker is open", async () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    const p = r.start({ mic: false });
    r.destroy();
    const { track, stream } = fakeStream();
    m.resolve(stream);
    await p;
    expect(track.stop).toHaveBeenCalled();
    expect(r.getState().status).toBe("idle");
  });
  it("ignores a second start while the first is pending", async () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    const p1 = r.start({ mic: false });
    await r.start({ mic: false });
    expect(m.getDisplayMedia).toHaveBeenCalledTimes(1);
    r.stop();
    const { track, stream } = fakeStream();
    m.resolve(stream);
    await p1;
    expect(track.stop).toHaveBeenCalled();
  });
  it("releases tracks when setting up the recorder fails", async () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    // jsdom has no MediaStream/MediaRecorder: setup throws after the screen was granted.
    const p = r.start({ mic: false });
    const { track, stream } = fakeStream();
    m.resolve(stream);
    await expect(p).rejects.toThrow();
    expect(track.stop).toHaveBeenCalled();
    expect(r.getState().status).toBe("idle");
  });
});

describe("recording sound", () => {
  it("sound off asks for no tab audio and never prompts for the mic", async () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    const p = r.start({ mic: false, audio: false });
    expect(m.getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    const { stream } = fakeStream();
    m.resolve(stream);
    await expect(p).rejects.toThrow(); // jsdom has no MediaRecorder
    expect((navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }).getUserMedia).not.toHaveBeenCalled();
  });
  it("asks for tab audio by default", () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    void r.start({ mic: false }).catch(() => {});
    expect(m.getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: true }));
    r.destroy();
  });
  it("remembers the sound choice per device, default on", async () => {
    vi.resetModules();
    localStorage.removeItem("ob:rec-sound");
    const a = await import("./recorder");
    expect(a.loadRecSound()).toBe(true);
    a.saveRecSound(false);
    expect(localStorage.getItem("ob:rec-sound")).toBe("0");
    vi.resetModules();
    const b = await import("./recorder");
    expect(b.loadRecSound()).toBe(false);
    b.saveRecSound(true);
  });
});
