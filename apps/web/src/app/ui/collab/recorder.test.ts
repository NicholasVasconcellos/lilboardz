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
  it("records video only when sound is off: no tab audio, no mic prompt", async () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    const p = r.start({ mic: true, sound: false });
    const { stream } = fakeStream();
    m.resolve(stream);
    await p.catch(() => {}); // jsdom has no MediaRecorder
    expect(m.getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });
  it("asks for tab audio by default", async () => {
    const m = mockDisplay();
    const r = new ScreenRecorder(() => {});
    const p = r.start({ mic: false });
    m.resolve(fakeStream().stream);
    await p.catch(() => {});
    expect(m.getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: true }));
  });
});
