import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerKind, suspendKinds } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { byText, click, flush, render } from "../../../test/render";
import { EngagePanel } from "./EngagePanel";
import { activityView, emptyView, fakeEditor, fakeHost, liveView, LINK } from "./fakeHost";
import { insertActivity, insertJoinCard } from "../../../engage/insert";

vi.mock("../../../engage/insert", () => ({ insertActivity: vi.fn(() => "shape:new"), insertJoinCard: vi.fn(() => "shape:jc") }));

let un: Array<() => void> = [];
let out: ReturnType<typeof render> | null = null;
afterEach(() => {
  out?.unmount();
  out = null;
  un.forEach((u) => u());
  un = [];
});

const mount = (host = fakeHost(), editor = fakeEditor()) => {
  out = render(<EngagePanel host={host} editor={editor} onShowJoin={vi.fn()} />);
  return { host, editor, el: out.host };
};

describe("EngagePanel", () => {
  it("no session: shows the intro and Start session; click starts one", () => {
    const { host, el } = mount();
    expect(el.textContent).toContain("Run live activities with people on their phones. They join with a QR code or a link. No account needed.");
    click(byText(el, "Start session"));
    expect(host.startSession).toHaveBeenCalledTimes(1);
    expect(byText(el, "Add join card")).not.toBeNull();
    expect(byText(el, "Add activity")).not.toBeNull();
    expect(byText(el, "End session")).toBeNull();
  });

  describe("live", () => {
    const realClip = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    let writeText: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      writeText = vi.fn(async () => {});
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    });
    afterEach(() => {
      if (realClip) Object.defineProperty(navigator, "clipboard", realClip);
      else delete (navigator as { clipboard?: unknown }).clipboard;
    });

    it("shows the count, QR, link field, Copy link and the activity list with states", async () => {
      const host = fakeHost(
        liveView({
          activities: [
            activityView({ id: "shape:a", title: "First?", state: "open", respondents: 12 }),
            activityView({ id: "shape:b", title: "Second?", state: "closed", respondents: 1, hidden: true }),
            activityView({ id: "shape:c", title: "Third?" }),
            activityView({ id: "shape:d", title: "Fourth?", known: false, label: "Update needed" }),
          ],
        }),
      );
      const { el, editor } = mount(host);
      expect(el.textContent).toContain("Session is live");
      expect(el.textContent).toContain("3 joined");
      expect(el.querySelector("svg.ob-engage-qr path")?.getAttribute("d")).toMatch(/^M\d+ \d+h\d+v1h-\d+z/);
      const field = el.querySelector<HTMLInputElement>('input[aria-label="Join link"]')!;
      expect(field.readOnly).toBe(true);
      expect(field.value).toBe(`https://lilboardz.example/join/#${LINK.engageId}`);
      click(byText(el, "Copy link"));
      await flush();
      expect(writeText).toHaveBeenCalledWith(field.value);
      expect(editor.toast).toHaveBeenCalledWith("Link copied");

      const items = [...el.querySelectorAll(".ob-engage-item")].map((b) => b.textContent);
      expect(items[0]).toContain("First?");
      expect(items[0]).toContain("Live");
      expect(items[0]).toContain("12 answers");
      expect(items[1]).toContain("Closed");
      expect(items[1]).toContain("Results hidden");
      expect(items[1]).toContain("1 answer");
      expect(items[2]).toContain("Draft");
      expect(items[3]).toContain("Update needed");
      click(el.querySelectorAll(".ob-engage-item")[0]);
      expect(editor.setSelection).toHaveBeenCalledWith(["shape:a"]);
      expect(editor.showBox).toHaveBeenCalled();
    });

    it("settings call the host", () => {
      const { host, el } = mount(fakeHost(liveView()));
      const boxes = [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      expect(boxes.map((b) => b.parentElement!.textContent!.trim())).toEqual(["Audience reactions", "Start activities when their slide is shown"]);
      click(boxes[0]);
      expect(host.setReactions).toHaveBeenCalledWith(false);
      click(boxes[1]);
      expect(host.setAutostart).toHaveBeenCalledWith(false);
    });

    it("other board members see no count", () => {
      const { el } = mount(fakeHost(liveView({ hosting: false, participants: null })));
      expect(el.textContent).toContain("Session is live");
      expect(el.textContent).not.toContain("joined");
    });
  });

  it("End session asks first; confirm calls endSession", () => {
    const { host, el } = mount(fakeHost(liveView()));
    click(byText(el, "End session"));
    expect(host.endSession).not.toHaveBeenCalled();
    const dlg = el.querySelector('[role="alertdialog"]')!;
    expect(dlg.textContent).toContain("End the session? Everyone on the join page is disconnected. Results stay on the board.");
    click(byText(dlg, "Cancel"));
    expect(el.querySelector('[role="alertdialog"]')).toBeNull();
    expect(host.endSession).not.toHaveBeenCalled();
    click(byText(el, "End session"));
    click(byText(el.querySelector('[role="alertdialog"]')!, "End session"));
    expect(host.endSession).toHaveBeenCalledTimes(1);
  });

  it('"The host is away." with Take over when the link exists and nobody hosts', () => {
    const { host, el } = mount(fakeHost(emptyView({ link: LINK, hostPresent: false })));
    expect(el.textContent).toContain("The host is away.");
    expect(el.textContent).not.toContain("Session is live");
    click(byText(el, "Take over"));
    expect(host.takeOver).toHaveBeenCalledTimes(1);
  });

  it('empty registry shows "No activity types yet."', () => {
    const restore = suspendKinds();
    try {
      const { el } = mount();
      click(byText(el, "Add activity"));
      expect(el.querySelector('[role="menu"]')!.textContent).toBe("No activity types yet.");
    } finally {
      restore();
    }
  });

  it("Add activity lists the production kinds", () => {
    const { el } = mount();
    click(byText(el, "Add activity"));
    const items = [...el.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent ?? "");
    expect(items.some((t) => t.includes("100 points"))).toBe(true);
    expect(items.some((t) => t.includes("Word cloud"))).toBe(true);
    expect(items.some((t) => t.includes("Multiple choice"))).toBe(true);
    expect(items.some((t) => t.includes("Open-ended"))).toBe(true);
  });

  it("Add activity lists registered kinds and inserts one; Add join card inserts a join card", () => {
    un.push(suspendKinds(), registerKind(testKind));
    const { el, editor } = mount();
    click(byText(el, "Add activity"));
    const item = [...el.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.includes("Test activity"))!;
    expect(item.textContent).toContain("Test activity");
    click(item);
    expect(insertActivity).toHaveBeenCalledWith(editor, "test");
    click(byText(el, "Add join card"));
    expect(insertJoinCard).toHaveBeenCalledWith(editor);
  });
});
