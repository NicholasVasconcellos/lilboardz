import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../engine/editor";
import { setKeyOverrides } from "../engine/keymap";
import { TOOLBAR_KEY } from "../prefs/toolbarLayout";
import { INTRO_KEY } from "../ui/IntroDialog";
import * as lib from "../store/library";
import TutorialBoard from "./TutorialBoard";
import { TOUR_ANCHORS } from "./anchors";
import { tutorialProgress } from "./progress";
import { flush } from "./testkit";
import type { TutorialRunner } from "./runner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => grad) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  tutorialProgress.reset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const w = window as unknown as { __editor?: Editor; __tour?: TutorialRunner };

async function render(tour: string) {
  await act(async () => {
    root.render(<TutorialBoard tour={tour} />);
  });
  await act(async () => {
    await flush();
  });
}

const card = () => host.querySelector<HTMLElement>(".ob-coach");
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label);

describe("TutorialBoard", () => {
  it("creates a non-persisted store and writes nothing to the library or the toolbar layout", async () => {
    const spy = vi.spyOn(lib, "library");
    await render("move-around");
    expect(w.__editor!.store.persistence).toBeNull();
    expect(w.__editor!.store.id).toBe("tutorial");
    expect(spy).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOOLBAR_KEY)).toBeNull();
    // The comment tool is hidden and Customize is off.
    expect(host.querySelector('.ob-toolbar [data-tb-id="comment"]')).toBeNull();
    expect(host.querySelector('[aria-label="Customize toolbar"]')).toBeNull();
  });

  it("a direct ?tour= visit marks the welcome intro seen", async () => {
    expect(localStorage.getItem(INTRO_KEY)).toBeNull();
    await render("move-around");
    expect(localStorage.getItem(INTRO_KEY)).toBe("1");
  });

  it("card is a non-modal dialog with labelled title and body", async () => {
    await render("move-around");
    const c = card()!;
    expect(c.getAttribute("role")).toBe("dialog");
    expect(c.getAttribute("aria-modal")).toBe("false");
    expect(document.getElementById(c.getAttribute("aria-labelledby")!)!.textContent).toBe("Pan the board");
    expect(document.getElementById(c.getAttribute("aria-describedby")!)!.textContent).toMatch(/Space/);
  });

  it("announces the step in the live region and does not move focus on step change", async () => {
    await render("move-around");
    const live = card()!.querySelector('[aria-live="polite"]')!;
    expect(live.textContent).toMatch(/^Step 1 of 3\. Pan the board\./);
    const before = document.activeElement;
    await act(async () => {
      w.__tour!.skip();
      await flush();
    });
    expect(live.textContent).toMatch(/^Step 2 of 3\. Zoom in and out\./);
    expect(document.activeElement).toBe(before);
  });

  it("Skip step, Back, Do it for me call the runner", async () => {
    await render("place-shapes");
    const r = w.__tour!;
    const skip = vi.spyOn(r, "skip"), back = vi.spyOn(r, "back"), doIt = vi.spyOn(r, "doItForMe");
    await act(async () => button("Skip step")!.click());
    await act(async () => button("Back")!.click());
    await act(async () => button("Do it for me")!.click());
    expect([skip, back, doIt].map((s) => s.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("Esc inside the card exits; Esc on the canvas does not", async () => {
    history.replaceState(null, "", "/app/?tour=move-around#board1");
    await render("move-around");
    w.__editor!.overlayCanvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(location.search).toBe("?tour=move-around");
    await act(async () => {
      card()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(location.search).toBe("");
    expect(location.hash).toBe("#board1");
  });

  it("the card's focus key follows a custom Move focus shortcut", async () => {
    await render("move-around");
    const ed = w.__editor!;
    const inCard = () => card()!.querySelector<HTMLButtonElement>("button")!;
    const key = (k: string) => new KeyboardEvent("keydown", { key: k, code: k, bubbles: true, cancelable: true });
    inCard().focus();
    inCard().dispatchEvent(key("F6"));
    expect(document.activeElement).toBe(ed.overlayCanvas);
    setKeyOverrides({ "tutorial.focusCoach": ["f2"] });
    try {
      inCard().focus();
      inCard().dispatchEvent(key("F6"));
      expect(document.activeElement).toBe(inCard());
      inCard().dispatchEvent(key("F2"));
      expect(document.activeElement).toBe(ed.overlayCanvas);
    } finally {
      setKeyOverrides({});
    }
  });

  it("no pulse class and still pictures when motion is off", async () => {
    const { prefs } = await import("../prefs/prefs");
    prefs.set({ reducedMotion: true });
    try {
      await render("move-around");
      expect(host.querySelector(".ob-coach-ring")!.classList.contains("is-pulsing")).toBe(false);
      expect(host.querySelector(".ob-coach-move")).toBeNull();
      expect(host.querySelector(".ob-coach-trail")).not.toBeNull();
    } finally {
      prefs.set({ reducedMotion: false });
    }
  });

  it("finishing marks the lesson done and offers the next one", async () => {
    const { prefs } = await import("../prefs/prefs");
    prefs.set({ reducedMotion: true }); // no success pause
    await render("move-around");
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        w.__tour!.doItForMe();
        await flush();
      });
    }
    prefs.set({ reducedMotion: false });
    expect(tutorialProgress.get().done).toContain("move-around");
    expect(card()!.textContent).toMatch(/Lesson done/);
    expect(card()!.textContent).toMatch(/Next up: Place shapes/);
    expect(button("Next lesson")).toBeDefined();
  });

  it("picker lists core lessons, shows check marks, Reset works", async () => {
    tutorialProgress.markDone("style");
    await render("menu");
    const rows = [...host.querySelectorAll(".ob-tour-row")];
    expect(rows.length).toBeGreaterThanOrEqual(7);
    const style = rows.find((r) => r.textContent?.includes("Style it"))!;
    expect(style.getAttribute("aria-label")).toBe("Again: Style it (done)");
    await act(async () => button("Reset progress")!.click());
    expect(tutorialProgress.get().done).toEqual([]);
  });

  it("an unavailable lesson id shows the picker", async () => {
    await render("not-a-lesson");
    expect(host.querySelector(".ob-tour-picker")).not.toBeNull();
    expect(card()).toBeNull();
  });

  it("every TOUR_ANCHORS id is found in rendered chrome", async () => {
    await render("connect-selected");
    const ed = w.__editor!;
    // Shape tool open (subbar) and two shapes selected (context bar with Group).
    await act(async () => {
      ed.setTool("geo");
      await flush();
    });
    const found = new Set([...host.querySelectorAll("[data-tour]")].map((e) => e.getAttribute("data-tour")));
    await act(async () => {
      ed.setTool("select");
      ed.setSelection(ed.store.shapes().map((s) => s.id));
      await flush();
    });
    for (const e of host.querySelectorAll("[data-tour]")) found.add(e.getAttribute("data-tour"));
    const missing = TOUR_ANCHORS.filter((id) => !found.has(id) && id !== "arrow-add" && id !== "flow-play");
    expect(missing).toEqual([]);
  });

  it("the arrow + button carries its anchor", async () => {
    await render("arrow-add-shape");
    const ed = w.__editor!;
    await act(async () => {
      ed.setSelection([w.__tour!.ctx().ref("r")!]);
      await flush();
    });
    expect(host.querySelector('[data-tour="arrow-add"]')).not.toBeNull();
  });

  it("the Play flow button carries its anchor", async () => {
    await render("flow-play");
    const ed = w.__editor!;
    await act(async () => {
      ed.setSelection([w.__tour!.ctx().ref("a")!]);
      await flush();
    });
    expect(host.querySelector('[data-tour="flow-play"]')).not.toBeNull();
  });
});
