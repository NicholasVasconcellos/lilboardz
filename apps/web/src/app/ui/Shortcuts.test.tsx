import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { ShortcutsDialog } from "./Shortcuts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ShortcutsDialog", () => {
  it("lists the Arrange group", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<ShortcutsDialog onClose={() => {}} />));
    const text = host.textContent ?? "";
    expect(text).toContain("Arrange");
    expect(text).toContain("Tidy up into a grid");
    expect(text).toContain("Auto-layout right / down");
    act(() => root.unmount());
    host.remove();
  });
});
