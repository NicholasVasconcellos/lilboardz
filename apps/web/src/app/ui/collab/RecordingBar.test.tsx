import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../../engine/editor";
import { RecordingBar, beginRecording } from "./RecordingBar";
import type { RecState, ScreenRecorder } from "./recorder";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeRecorder(start: () => Promise<void> = async () => {}) {
  let state: RecState = { status: "idle" };
  const ls = new Set<() => void>();
  const r = {
    getState: () => state,
    subscribe: (l: () => void) => (ls.add(l), () => void ls.delete(l)),
    start: vi.fn(start),
    stop: vi.fn(),
    micLevel: () => 0.5,
    set(s: RecState) {
      state = s;
      for (const l of ls) l();
    },
  };
  return r;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("RecordingBar", () => {
  it("renders nothing when idle", () => {
    const rec = fakeRecorder();
    act(() => root.render(<RecordingBar recorder={rec as unknown as ScreenRecorder} />));
    expect(host.innerHTML).toBe("");
  });
  it("shows a waiting state while the picker is open, with cancel", () => {
    const rec = fakeRecorder();
    rec.set({ status: "starting" });
    act(() => root.render(<RecordingBar recorder={rec as unknown as ScreenRecorder} />));
    expect(host.textContent).toContain("Pick a screen");
    act(() => host.querySelector("button")!.click());
    expect(rec.stop).toHaveBeenCalled();
  });
  it("shows the pulsing dot, timer, live mic and stop while recording", () => {
    const rec = fakeRecorder();
    rec.set({ status: "recording", startedAt: Date.now() - 65_000, mic: "on" });
    act(() => root.render(<RecordingBar recorder={rec as unknown as ScreenRecorder} />));
    expect(host.querySelector(".ob-rec-dot")).not.toBeNull();
    expect(host.querySelector(".ob-rec-time")!.textContent).toMatch(/^1:0\d$/);
    expect(host.querySelector("[aria-label='Mic on']")).not.toBeNull();
    expect(host.querySelector(".ob-mic-level")).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>("[aria-label='Stop recording and save']")!.click());
    expect(rec.stop).toHaveBeenCalled();
  });
  it("shows a blocked mic", () => {
    const rec = fakeRecorder();
    rec.set({ status: "recording", startedAt: Date.now(), mic: "blocked" });
    act(() => root.render(<RecordingBar recorder={rec as unknown as ScreenRecorder} />));
    expect(host.querySelector("[aria-label='Mic blocked']")).not.toBeNull();
    expect(host.querySelector(".ob-mic-level")).toBeNull();
  });
});

describe("beginRecording", () => {
  it("toasts every start failure, including a cancelled picker", async () => {
    const rec = fakeRecorder(() => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })));
    const editor = { toast: vi.fn() } as unknown as Editor;
    await beginRecording(rec as unknown as ScreenRecorder, editor, { mic: true });
    expect(editor.toast).toHaveBeenCalledWith(expect.stringMatching(/recording/i));
  });
  it("warns when recording started without the mic", async () => {
    const rec = fakeRecorder();
    rec.start.mockImplementation(async () => rec.set({ status: "recording", startedAt: 0, mic: "blocked" }));
    const editor = { toast: vi.fn() } as unknown as Editor;
    await beginRecording(rec as unknown as ScreenRecorder, editor, { mic: true });
    expect(editor.toast).toHaveBeenCalledWith(expect.stringMatching(/mic/));
  });
});
