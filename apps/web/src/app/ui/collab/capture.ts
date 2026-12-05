/** Helpers for screen capture on the presenter bar: audio choice, file names, screenshot. */
import { safeFileName } from "../../engine/file";

/** Which audio sources a recording asks for. Sound off asks for none (no mic prompt). */
export function audioPlan(o: { sound: boolean; mic: boolean }): { display: boolean; mic: boolean } {
  return o.sound ? { display: true, mic: o.mic } : { display: false, mic: false };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `<board>-<kind>-YYYY-MM-DD-HHMM[SS].<ext>`; screenshots add seconds so quick shots don't clash. */
export function captureFileName(boardName: string, kind: "recording" | "screenshot", d: Date, ext: string): string {
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${kind === "screenshot" ? pad(d.getSeconds()) : ""}`;
  return `${safeFileName(boardName)}-${kind}-${stamp}.${ext}`;
}

const SOUND_KEY = "ob:rec-sound";

/** Saved "record sound" choice; on by default. */
export function readSound(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeSound(v: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, v ? "1" : "0");
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

/** PNG of a canvas, or null when the browser refuses (e.g. a tainted canvas). */
export function canvasPng(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      c.toBlob((b) => resolve(b), "image/png");
    } catch {
      resolve(null);
    }
  });
}
