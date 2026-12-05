import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../../engine/editor";
import type { BoardSession } from "../../../sync/session";
import { PresenterBar } from "./Overlays";
import type { RecState, ScreenRecorder } from "./recorder";
import { readSound, writeSound } from "./capture";
import * as file from "../../engine/file";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeSession() {
  const view = { presenting: true };
  return {
    subscribe: () => () => {},
    getView: () => view,
    slides: () => [],
    slideIndex: () => -1,
    step: vi.fn(),
    stopPresenting: vi.fn(),
  } as unknown as BoardSession;
}

function fakeRecorder() {
  let state: RecState = { status: "idle" };
  const ls = new Set<() => void>();
  return {
    getState: () => state,
    subscribe: (l: () => void) => (ls.add(l), () => void ls.delete(l)),
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    set(s: RecState) {
      state = s;
      for (const l of ls) l();
    },
  };
}

const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
let root: Root;
let host: HTMLDivElement;
const btn = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

function fakeEditor(blob: Blob | null) {
  const canvas = { toBlob: (cb: (b: Blob | null) => void) => cb(blob) } as unknown as HTMLCanvasElement;
  return { toast: vi.fn(), sceneCanvas: canvas, store: { getName: () => "My board" } } as unknown as Editor & { toast: ReturnType<typeof vi.fn> };
}

function setSupported(on: boolean) {
  if (on) {
    vi.stubGlobal("MediaRecorder", class {});
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia: vi.fn() } });
  } else {
    vi.stubGlobal("MediaRecorder", undefined);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
  }
}

function render(editor: Editor, rec: ReturnType<typeof fakeRecorder>) {
  act(() => root.render(<PresenterBar session={fakeSession()} editor={editor} recorder={rec as unknown as ScreenRecorder} />));
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  writeSound(true);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia);
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices;
});

describe("PresenterBar capture controls", () => {
  it("saves a PNG screenshot of the view, or toasts when the browser refuses", async () => {
    setSupported(true);
    const dl = vi.spyOn(file, "downloadBlob").mockImplementation(() => {});
    const png = new Blob(["x"], { type: "image/png" });
    const ed = fakeEditor(png);
    render(ed, fakeRecorder());
    await act(async () => btn("Take screenshot")!.click());
    expect(dl).toHaveBeenCalledWith(png, expect.stringMatching(/^My board-screenshot-\d{4}-\d\d-\d\d-\d{6}\.png$/));

    const bad = fakeEditor(null);
    render(bad, fakeRecorder());
    await act(async () => btn("Take screenshot")!.click());
    expect(bad.toast).toHaveBeenCalledWith("Couldn't capture the screen.");
  });

  it("records with the sound choice; the toggle is locked while recording", () => {
    setSupported(true);
    const rec = fakeRecorder();
    render(fakeEditor(null), rec);
    act(() => btn("Record sound")!.click());
    expect(readSound()).toBe(false);
    expect(btn("Record sound")!.getAttribute("aria-pressed")).toBe("false");
    act(() => btn("Record screen")!.click());
    expect(rec.start).toHaveBeenCalledWith({ mic: false, sound: false });

    act(() => rec.set({ status: "recording", startedAt: Date.now(), mic: "on" }));
    expect(btn("Record screen")).toBeNull();
    expect(btn("Record sound")!.getAttribute("aria-disabled")).toBe("true");
    act(() => btn("Record sound")!.click());
    expect(readSound()).toBe(false);
    act(() => btn("Stop recording and save")!.click());
    expect(rec.stop).toHaveBeenCalled();
  });

  it("hides record and sound where recording isn't supported; screenshot stays", () => {
    setSupported(false);
    render(fakeEditor(null), fakeRecorder());
    expect(btn("Record screen")).toBeNull();
    expect(btn("Record sound")).toBeNull();
    expect(btn("Take screenshot")).not.toBeNull();
  });
});

describe("PresenterBar Join button", () => {
  it("shows Join while an engage session link exists and opens the join view", async () => {
    const { fakeHost, liveView, emptyView } = await import("../engage/fakeHost");
    setSupported(false);
    const onJoin = vi.fn();
    const eh = fakeHost(emptyView());
    act(() =>
      root.render(<PresenterBar session={fakeSession()} editor={fakeEditor(null)} recorder={fakeRecorder() as unknown as ScreenRecorder} onJoin={onJoin} engage={eh} />),
    );
    const join = () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Join");
    expect(join()).toBeUndefined();
    act(() => eh.setView(liveView()));
    act(() => join()!.click());
    expect(onJoin).toHaveBeenCalledTimes(1);
  });
});
