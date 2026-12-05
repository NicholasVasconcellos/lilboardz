import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../../engine/editor";
import type { BoardSession } from "../../../sync/session";
import { PresenterBar } from "./Overlays";
import { loadRecSound, saveRecSound, type RecState, type ScreenRecorder } from "./recorder";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeSession(slides: Array<{ id: string; props: { name: string } }>, index: number) {
  const view = { presenting: true };
  return {
    subscribe: () => () => {},
    getView: () => view,
    slides: () => slides,
    slideIndex: () => index,
    step: vi.fn(),
    stopPresenting: vi.fn(),
  } as unknown as BoardSession;
}

function fakeRecorder() {
  let state: RecState = { status: "idle" };
  const ls = new Set<() => void>();
  const r = {
    getState: () => state,
    subscribe: (l: () => void) => (ls.add(l), () => void ls.delete(l)),
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    set(s: RecState) {
      state = s;
      for (const l of ls) l();
    },
  };
  return r;
}

const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
let root: Root;
let host: HTMLDivElement;
const editor = { toast: vi.fn() } as unknown as Editor;
const btn = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

function setSupported(on: boolean) {
  if (on) {
    vi.stubGlobal("MediaRecorder", class {});
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia: vi.fn() } });
  } else {
    vi.stubGlobal("MediaRecorder", undefined);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
  }
}

function render(session: BoardSession, rec: ReturnType<typeof fakeRecorder>, onScreenshot = vi.fn()) {
  act(() => root.render(<PresenterBar session={session} editor={editor} recorder={rec as unknown as ScreenRecorder} onScreenshot={onScreenshot} />));
  return onScreenshot;
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  saveRecSound(true);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia);
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices;
});

describe("PresenterBar capture controls", () => {
  it("screenshots the current slide, or the whole board without slides", () => {
    setSupported(true);
    const shot = render(fakeSession([{ id: "f1", props: { name: "A" } }, { id: "f2", props: { name: "B" } }], 1), fakeRecorder());
    act(() => btn("Save screenshot of this slide")!.click());
    expect(shot).toHaveBeenCalledWith(["f2"]);
    const shot2 = render(fakeSession([], -1), fakeRecorder());
    act(() => btn("Save screenshot of the board")!.click());
    expect(shot2).toHaveBeenCalledWith(null);
  });

  it("starts recording with the sound choice and shows the stop control while recording", () => {
    setSupported(true);
    const rec = fakeRecorder();
    render(fakeSession([], -1), rec);
    act(() => btn("Record sound")!.click());
    expect(loadRecSound()).toBe(false);
    expect(btn("Record sound")!.getAttribute("aria-pressed")).toBe("false");
    act(() => btn("Record screen")!.click());
    expect(rec.start).toHaveBeenCalledWith({ mic: false, audio: false });

    act(() => rec.set({ status: "recording", startedAt: Date.now() }));
    expect(btn("Record screen")).toBeNull();
    expect(btn("Record sound")!.getAttribute("aria-disabled")).toBe("true");
    act(() => btn("Record sound")!.click());
    expect(loadRecSound()).toBe(false);
    act(() => btn("Stop recording and save")!.click());
    expect(rec.stop).toHaveBeenCalled();
  });

  it("hides record and sound where recording isn't supported; screenshot stays", () => {
    setSupported(false);
    render(fakeSession([], -1), fakeRecorder());
    expect(btn("Record screen")).toBeNull();
    expect(btn("Record sound")).toBeNull();
    expect(btn("Save screenshot of the board")).not.toBeNull();
  });
});
