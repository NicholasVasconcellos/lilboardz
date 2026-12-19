/**
 * Small React test helper (createRoot + act), so kind tests stay short.
 * No React Testing Library (plan 01, 12.5).
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function render(el: ReactElement): { host: HTMLElement; rerender(el: ReactElement): void; unmount(): void } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return {
    host,
    rerender: (next) => act(() => root.render(next)),
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

export function click(el: Element | null | undefined) {
  if (!el) throw new Error("click: no element");
  act(() => {
    (el as HTMLElement).click();
  });
}

/** Set an input/textarea value the way React notices, then fire input. */
export function type(el: Element | null | undefined, value: string) {
  if (!el) throw new Error("type: no element");
  const input = el as HTMLInputElement | HTMLTextAreaElement;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Find a button by its visible text (trimmed). */
export function byText(root: ParentNode, text: string, selector = "button"): HTMLElement | null {
  return ([...root.querySelectorAll(selector)] as HTMLElement[]).find((b) => b.textContent?.trim() === text) ?? null;
}

export async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}
