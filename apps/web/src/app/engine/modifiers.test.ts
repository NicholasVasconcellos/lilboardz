import { describe, expect, it } from "vitest";
import { isMacSecondaryClick, toggleMod } from "./modifiers";

const k = (ctrlKey: boolean, metaKey: boolean, button = 0) => ({ ctrlKey, metaKey, button });

describe("pointer modifiers", () => {
  it("toggleMod: Mac uses Cmd only", () => {
    expect(toggleMod(k(false, true), true)).toBe(true);
    expect(toggleMod(k(true, false), true)).toBe(false);
  });
  it("toggleMod: Windows uses Ctrl only", () => {
    expect(toggleMod(k(true, false), false)).toBe(true);
    expect(toggleMod(k(false, true), false)).toBe(false);
  });
  it("isMacSecondaryClick: Ctrl+left on Mac only, false with Cmd held, false off Mac", () => {
    expect(isMacSecondaryClick(k(true, false), true)).toBe(true);
    expect(isMacSecondaryClick(k(true, true), true)).toBe(false);
    expect(isMacSecondaryClick(k(true, false, 2), true)).toBe(false);
    expect(isMacSecondaryClick(k(true, false), false)).toBe(false);
  });
});
