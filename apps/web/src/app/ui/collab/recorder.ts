/**
 * Screen recording in the browser: getDisplayMedia + MediaRecorder, saved as a
 * local file. Nothing is uploaded. Optional microphone is mixed in.
 */
import { audioPlan } from "./capture";

export type RecState = { status: "idle" } | { status: "recording"; startedAt: number };

const TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
}

export class ScreenRecorder {
  private state: RecState = { status: "idle" };
  private listeners = new Set<() => void>();
  private rec: MediaRecorder | null = null;
  private streams: MediaStream[] = [];
  private audio: AudioContext | null = null;

  constructor(private readonly save: (blob: Blob, ext: string) => void) {}

  getState = () => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  private set(s: RecState) {
    this.state = s;
    for (const l of this.listeners) l();
  }

  /** A start() is waiting on the browser (screen picker, mic prompt). */
  private starting = false;
  /** Set by stop()/destroy() while starting: the pending start gives up and releases what it got. */
  private abortStart = false;
  private destroyed = false;

  /**
   * Start recording. A second call while starting or recording does nothing; after destroy() too.
   * `sound: false` records video only (no tab audio, no mic prompt); default true.
   */
  async start(opts: { mic: boolean; sound?: boolean }): Promise<void> {
    if (this.rec || this.starting || this.destroyed) return;
    this.starting = true;
    this.abortStart = false;
    const got: MediaStream[] = [];
    let audio: AudioContext | null = null;
    const release = () => {
      for (const s of got) for (const t of s.getTracks()) t.stop();
      void audio?.close().catch(() => {});
    };
    const plan = audioPlan({ sound: opts.sound ?? true, mic: opts.mic });
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: plan.display,
        // Chrome hints: offer this tab first.
        preferCurrentTab: true,
        selfBrowserSurface: "include",
      } as DisplayMediaStreamOptions);
      got.push(display);
      if (this.abortStart) return release();
      const tracks: MediaStreamTrack[] = [...display.getVideoTracks()];
      let mic: MediaStream | null = null;
      if (plan.mic) {
        try {
          mic = await navigator.mediaDevices.getUserMedia({ audio: true });
          got.push(mic);
        } catch {
          mic = null;
        }
        if (this.abortStart) return release();
      }
      const audioSources = [display, mic].filter((s): s is MediaStream => !!s && s.getAudioTracks().length > 0);
      if (audioSources.length === 1) tracks.push(...audioSources[0]!.getAudioTracks());
      else if (audioSources.length > 1) {
        audio = new AudioContext();
        const dest = audio.createMediaStreamDestination();
        for (const s of audioSources) audio.createMediaStreamSource(s).connect(dest);
        tracks.push(...dest.stream.getAudioTracks());
      }
      const stream = new MediaStream(tracks);
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        const type = rec.mimeType || mimeType || "video/webm";
        if (chunks.length) this.save(new Blob(chunks, { type }), type.includes("mp4") ? "mp4" : "webm");
        this.cleanup();
      };
      rec.start(1000);
      // Started: from here on cleanup() owns the streams.
      this.streams = got;
      this.audio = audio;
      this.rec = rec;
      // The browser's own "Stop sharing" button ends the recording too.
      display.getVideoTracks()[0]?.addEventListener("ended", () => this.stop());
      this.set({ status: "recording", startedAt: Date.now() });
    } catch (e) {
      release();
      throw e;
    } finally {
      this.starting = false;
    }
  }

  stop() {
    if (this.starting) this.abortStart = true;
    if (this.rec && this.rec.state !== "inactive") this.rec.stop();
    else this.cleanup();
  }

  private cleanup() {
    for (const s of this.streams) for (const t of s.getTracks()) t.stop();
    this.streams = [];
    void this.audio?.close().catch(() => {});
    this.audio = null;
    this.rec = null;
    if (this.state.status !== "idle") this.set({ status: "idle" });
  }

  destroy() {
    this.destroyed = true;
    this.stop();
    this.listeners.clear();
  }
}
