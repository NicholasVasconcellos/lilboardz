import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor, FlowUi, UiState } from "../engine/editor";
import { FlowPlayerBar } from "./FlowPlayerBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeEditor(flow: FlowUi | null) {
  const ui = { playback: flow } as UiState;
  return {
    getUi: () => ui,
    subscribeUi: () => () => {},
    flowCommand: vi.fn(),
    stopFlow: vi.fn(),
  } as unknown as Editor & { flowCommand: ReturnType<typeof vi.fn>; stopFlow: ReturnType<typeof vi.fn> };
}

const FLOW: FlowUi = { playing: true, step: 2, total: 5, speed: 1, loop: false, dim: true, follow: false, atEnd: false, label: "Step 2 of 5: Review" };

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const btn = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`)!;

describe("FlowPlayerBar", () => {
  it("renders nothing when ui.playback is null", () => {
    act(() => root.render(<FlowPlayerBar editor={fakeEditor(null)} />));
    expect(host.innerHTML).toBe("");
  });

  it("buttons call flowCommand / stopFlow; toggles expose aria-pressed", () => {
    const ed = fakeEditor(FLOW);
    act(() => root.render(<FlowPlayerBar editor={ed} />));
    expect(host.querySelector('[role="toolbar"]')?.getAttribute("aria-label")).toBe("Flow playback");
    btn("Pause").click();
    btn("Step back").click();
    btn("Step forward").click();
    btn("Speed").click();
    btn("Loop").click();
    btn("Dim the rest").click();
    btn("Follow").click();
    expect(ed.flowCommand.mock.calls.map((c) => c[0])).toEqual(["toggle", "prev", "next", "speed", "loop", "dim", "follow"]);
    btn("Stop").click();
    expect(ed.stopFlow).toHaveBeenCalled();
    expect(btn("Loop").getAttribute("aria-pressed")).toBe("false");
    expect(btn("Dim the rest").getAttribute("aria-pressed")).toBe("true");
    expect(btn("Pause").getAttribute("aria-pressed")).toBeNull();
    expect(host.textContent).toContain("2 / 5");
  });

  it("the live region shows the label as text", () => {
    const evil = '<img src=x onerror="alert(1)">';
    act(() => root.render(<FlowPlayerBar editor={fakeEditor({ ...FLOW, playing: false, label: `Step 1 of 5: ${evil}` })} />));
    const live = host.querySelector('[aria-live="polite"]')!;
    expect(live.textContent).toBe(`Step 1 of 5: ${evil}`);
    expect(host.querySelector("img")).toBeNull();
    expect(btn("Play")).toBeTruthy();
  });

  it("paused on the last step: the play button says Replay and still sends toggle", () => {
    const ed = fakeEditor({ ...FLOW, playing: false, step: 5, atEnd: true });
    act(() => root.render(<FlowPlayerBar editor={ed} />));
    expect(btn("Play")).toBeNull();
    btn("Replay from step 1").click();
    expect(ed.flowCommand).toHaveBeenCalledWith("toggle");
  });
});
