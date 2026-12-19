import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Stepper } from "./parts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const input = () => host.querySelector("input")!;
/** Type into the field the way React sees it. */
function type(text: string) {
  const el = input();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const key = (k: string) => act(() => { input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
const focus = () => act(() => input().focus());

function render(props: Partial<Parameters<typeof Stepper>[0]> = {}) {
  const onChange = vi.fn();
  const onAuto = vi.fn();
  act(() => root.render(<Stepper label="Font size" value={24} min={4} max={400} onChange={onChange} onAuto={onAuto} {...props} />));
  return { onChange, onAuto };
}

describe("Stepper", () => {
  it("can be cleared and retyped; applies on Enter, not per keystroke", () => {
    const { onChange } = render();
    focus();
    type("");
    expect(input().value).toBe("");
    type("1");
    type("12");
    expect(onChange).not.toHaveBeenCalled();
    key("Enter");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(12);
  });

  it("Escape cancels what was typed", () => {
    const { onChange } = render();
    focus();
    type("90");
    key("Escape");
    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe("24");
  });

  it("clearing an own size, or typing auto, goes back to Auto", () => {
    const a = render();
    focus();
    type("");
    key("Enter");
    expect(a.onAuto).toHaveBeenCalledTimes(1);
    const b = render();
    focus();
    type("auto");
    key("Enter");
    expect(b.onAuto).toHaveBeenCalledTimes(1);
  });

  it("focus then leave on a mixed selection changes nothing", () => {
    const { onAuto, onChange } = render({ value: null, auto: null });
    focus();
    act(() => input().blur());
    expect(onAuto).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows Auto and steps from the fitted size", () => {
    const { onChange } = render({ value: null, auto: 67, step: (v, d) => v + d * 10 });
    expect(input().value).toBe("Auto");
    expect(input().title).toContain("67");
    key("ArrowUp");
    expect(onChange).toHaveBeenCalledWith(77);
  });
});
