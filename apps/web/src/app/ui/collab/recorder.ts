/**
 * Screen recording in the browser: getDisplayMedia + MediaRecorder, saved as a
 * local file. Nothing is uploaded. Optional microphone is mixed in.
 */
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

  async start(opts: { mic: boolean }): Promise<void> {
    if (this.rec) return;
    const display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: true,
      // Chrome hints: offer this tab first.
      preferCurrentTab: true,
      selfBrowserSurface: "include",
    } as DisplayMediaStreamOptions);
    this.streams = [display];
    const tracks: MediaStreamTrack[] = [...display.getVideoTracks()];
    let mic: MediaStream | null = null;
    if (opts.mic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.streams.push(mic);
      } catch {
        mic = null;
      }
    }
    const audioSources = [display, mic].filter((s): s is MediaStream => !!s && s.getAudioTracks().length > 0);
    if (audioSources.length === 1) tracks.push(...audioSources[0]!.getAudioTracks());
    else if (audioSources.length > 1) {
      this.audio = new AudioContext();
      const dest = this.audio.createMediaStreamDestination();
      for (const s of audioSources) this.audio.createMediaStreamSource(s).connect(dest);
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
    // The browser's own "Stop sharing" button ends the recording too.
    display.getVideoTracks()[0]?.addEventListener("ended", () => this.stop());
    rec.start(1000);
    this.rec = rec;
    this.set({ status: "recording", startedAt: Date.now() });
  }

  stop() {
    if (this.rec && this.rec.state !== "inactive") this.rec.stop();
    else this.cleanup();
  }

  private cleanup() {
    for (const s of this.streams) for (const t of s.getTracks()) t.stop();
    this.streams = [];
    void this.audio?.close();
    this.audio = null;
    this.rec = null;
    if (this.state.status !== "idle") this.set({ status: "idle" });
  }

  destroy() {
    this.stop();
    this.listeners.clear();
  }
}
