import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { INTRO_KEY, IntroDialog, markIntroSeen, shouldShowIntro } from "./IntroDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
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

const dialog = () => host.querySelector('[role="dialog"]');

describe("intro storage", () => {
  it("shows until marked seen", () => {
    const s = memStorage();
    expect(shouldShowIntro(s)).toBe(true);
    markIntroSeen(s);
    expect(s.m.get(INTRO_KEY)).toBe("1");
    expect(shouldShowIntro(s)).toBe(false);
  });
  it("stays hidden when storage is missing or throws", () => {
    expect(shouldShowIntro(null)).toBe(false);
    const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(shouldShowIntro(bad)).toBe(false);
    expect(() => markIntroSeen(bad)).not.toThrow();
  });
});

describe("IntroDialog", () => {
  it("shows on first visit, closes on Start, and stays closed", () => {
    const s = memStorage();
    act(() => root.render(<IntroDialog storage={s} />));
    expect(dialog()).not.toBeNull();
    expect(dialog()!.getAttribute("aria-modal")).toBe("true");
    const start = [...host.querySelectorAll("button")].find((b) => b.textContent === "Start drawing")!;
    expect(document.activeElement).toBe(start);
    act(() => start.click());
    expect(dialog()).toBeNull();
    expect(shouldShowIntro(s)).toBe(false);
    act(() => root.render(<></>));
    act(() => root.render(<IntroDialog storage={s} />));
    expect(dialog()).toBeNull();
  });

  it("closes on Escape and marks seen", () => {
    const s = memStorage();
    act(() => root.render(<IntroDialog storage={s} />));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(dialog()).toBeNull();
    expect(s.m.get(INTRO_KEY)).toBe("1");
  });

  it("closes on a scrim click", () => {
    const s = memStorage();
    act(() => root.render(<IntroDialog storage={s} />));
    const scrim = host.querySelector(".ob-scrim")!;
    act(() => { scrim.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
    expect(dialog()).toBeNull();
  });

  it("does not show once seen", () => {
    const s = memStorage();
    markIntroSeen(s);
    act(() => root.render(<IntroDialog storage={s} />));
    expect(dialog()).toBeNull();
  });

  it("links to the repo in a new tab without opener", () => {
    act(() => root.render(<IntroDialog storage={memStorage()} />));
    const a = host.querySelector("a")!;
    expect(a.getAttribute("rel")).toContain("noopener");
    expect(a.getAttribute("target")).toBe("_blank");
  });
});
