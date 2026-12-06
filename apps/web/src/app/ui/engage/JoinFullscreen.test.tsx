import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { byText, click, render } from "../../../test/render";
import { JoinFullscreen } from "./JoinFullscreen";
import { emptyView, fakeHost, liveView, LINK } from "./fakeHost";
import type { EngageHostApi } from "../../../engage/hostTypes";

let out: ReturnType<typeof render> | null = null;
afterEach(() => {
  out?.unmount();
  out = null;
});

/** An opener button that toggles the view, like the panel and the presenter bar do. */
function Harness({ host }: { host: EngageHostApi }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button id="opener" onClick={() => setOpen(true)}>Show join screen</button>
      {open && <JoinFullscreen host={host} toast={vi.fn()} onClose={() => setOpen(false)} />}
    </>
  );
}

const esc = () => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

describe("JoinFullscreen", () => {
  it("renders an SVG QR, the link and the count", () => {
    out = render(<JoinFullscreen host={fakeHost(liveView())} toast={vi.fn()} onClose={vi.fn()} />);
    const el = out.host;
    expect(el.querySelector("h2")!.textContent).toBe("Join in");
    const svg = el.querySelector("svg.ob-engage-qr")!;
    expect(svg.getAttribute("role")).toBe("img");
    const d = svg.querySelector("path")!.getAttribute("d")!;
    expect(d).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
    // Black on white whatever the theme, with a quiet zone of 4 modules.
    expect(svg.querySelector("rect")!.getAttribute("fill")).toBe("#fff");
    expect(svg.getAttribute("viewBox")).toMatch(/^-4 -4 \d+ \d+$/);
    expect(el.textContent).toContain(`https://lilboardz.example/join/#${LINK.engageId}`);
    expect(byText(el, "Copy link")).not.toBeNull();
    expect(el.textContent).toContain("3 joined");
    expect(el.querySelector('[role="dialog"]')!.getAttribute("aria-modal")).toBe("true");
  });

  it("without a session shows the placeholder", () => {
    out = render(<JoinFullscreen host={fakeHost(emptyView())} toast={vi.fn()} onClose={vi.fn()} />);
    expect(out.host.querySelector("svg")).toBeNull();
    expect(out.host.textContent).toContain("Start a session to show the join code.");
  });

  it("Esc closes; focus returns to the opener", () => {
    out = render(<Harness host={fakeHost(liveView())} />);
    const opener = out.host.querySelector<HTMLButtonElement>("#opener")!;
    act(() => opener.focus());
    click(opener);
    expect(out.host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe("Close");
    esc();
    expect(out.host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("Close button and a click on the backdrop close", () => {
    out = render(<Harness host={fakeHost(liveView())} />);
    const opener = out.host.querySelector<HTMLButtonElement>("#opener")!;
    click(opener);
    click(byText(out.host, "Close"));
    expect(out.host.querySelector('[role="dialog"]')).toBeNull();
    click(opener);
    const scrim = out.host.querySelector(".ob-engage-full-scrim")!;
    act(() => void scrim.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect(out.host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("Tab stays inside the dialog", () => {
    out = render(<Harness host={fakeHost(liveView())} />);
    click(out.host.querySelector("#opener"));
    const dlg = out.host.querySelector<HTMLElement>('[role="dialog"]')!;
    const copy = byText(dlg, "Copy link")!;
    act(() => copy.focus());
    act(() => void copy.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })));
    expect(document.activeElement?.textContent).toBe("Close");
  });
});
