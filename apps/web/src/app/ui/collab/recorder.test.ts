import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenRecorder, startErrorMessage } from "./recorder";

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
  it("shows a starting state while the picker is open, then idle when it fails", async () => {
    const getDisplayMedia = vi.fn(() => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" })));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia, getUserMedia: vi.fn() } });
    const r = new ScreenRecorder(() => {});
    const seen: string[] = [];
    r.subscribe(() => seen.push(r.getState().status));
    await expect(r.start({ mic: false })).rejects.toThrow();
    expect(seen).toEqual(["starting", "idle"]);
  });
  describe("mic state", () => {
    function stubRecording(getUserMedia: () => Promise<MediaStream>) {
      const m = mockDisplay();
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia: m.getDisplayMedia, getUserMedia: vi.fn(getUserMedia) } });
      vi.stubGlobal("MediaStream", class { constructor(public tracks: unknown[]) {} });
      vi.stubGlobal(
        "MediaRecorder",
        Object.assign(
          class {
            state = "recording";
            mimeType = "video/webm";
            start() {}
            stop() {}
          },
          { isTypeSupported: () => true },
        ),
      );
      return m;
    }
    afterEach(() => vi.unstubAllGlobals());
    it("is on when the mic is granted", async () => {
      const mic = { getTracks: () => [], getAudioTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
      const m = stubRecording(() => Promise.resolve(mic));
      const r = new ScreenRecorder(() => {});
      const p = r.start({ mic: true });
      m.resolve(fakeStream().stream);
      await p;
      expect(r.getState()).toMatchObject({ status: "recording", mic: "on" });
      expect(r.micLevel()).toBe(0); // no AudioContext in jsdom: no meter, no crash
      r.destroy();
    });
    it("is blocked when the mic is denied", async () => {
      const m = stubRecording(() => Promise.reject(new Error("denied")));
      const r = new ScreenRecorder(() => {});
      const p = r.start({ mic: true });
      m.resolve(fakeStream().stream);
      await p;
      expect(r.getState()).toMatchObject({ status: "recording", mic: "blocked" });
      r.destroy();
    });
    it("is off when not asked for", async () => {
      const m = stubRecording(() => Promise.resolve(fakeStream().stream));
      const r = new ScreenRecorder(() => {});
      const p = r.start({ mic: false });
      m.resolve(fakeStream().stream);
      await p;
      expect(r.getState()).toMatchObject({ status: "recording", mic: "off" });
      r.destroy();
    });
  });
});

describe("startErrorMessage", () => {
  const err = (name: string) => Object.assign(new Error(name), { name });
  it("says recording is blocked when the page can't capture (embedded preview)", () => {
    expect(startErrorMessage(err("NotAllowedError"), false)).toMatch(/blocked on this page/);
  });
  it("explains a cancelled or denied picker instead of staying silent", () => {
    expect(startErrorMessage(err("NotAllowedError"), true)).toMatch(/cancelled or blocked/);
  });
  it("has a fallback", () => {
    expect(startErrorMessage(new Error("x"), true)).toBe("Couldn't start recording.");
  });
});
