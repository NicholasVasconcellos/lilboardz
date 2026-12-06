import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { setPlatformForTests } from "../engine/platform";
import { BuildHint } from "./BuildHint";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => setPlatformForTests(null));

function render(mode: "chain" | "fork" | null): string {
  const el = document.createElement("div");
  const root = createRoot(el);
  act(() => root.render(<BuildHint mode={mode} />));
  const text = el.textContent ?? "";
  act(() => root.unmount());
  return text;
}

describe("BuildHint", () => {
  it("renders nothing outside a session", () => {
    expect(render(null)).toBe("");
  });
  it("shows Alt on Windows/Linux and ⌥ on Mac, from the keymap", () => {
    setPlatformForTests("other");
    expect(render("chain")).toContain("Alt + arrows add · Alt+Shift + arrows branch");
    setPlatformForTests("mac");
    expect(render("chain")).toContain("⌥ + arrows add · ⌥⇧ + arrows branch");
  });
  it("fork mode explains the outlined shape", () => {
    expect(render("fork")).toMatch(/^Branching · .* \+ arrows add from the outlined shape · Esc done$/);
  });
});
