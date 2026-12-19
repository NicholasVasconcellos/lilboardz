import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerKind } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { byText, click, flush, render } from "../../../test/render";
import { ActivityOverlay, MAX_OVERLAYS, pickOverlays } from "./ActivityOverlay";
import { setEmptyTitle, setNotReady } from "./notReady";
import { activityView, emptyView, fakeEditor, fakeHost, liveView, LINK, type FakeHost } from "./fakeHost";
import type { EngageActivityView } from "../../../engage/hostTypes";

let out: ReturnType<typeof render> | null = null;
let un: Array<() => void> = [];
afterEach(() => {
  out?.unmount();
  out = null;
  un.forEach((u) => u());
  un = [];
});

const TITLE = "Which option do we pick?";

function mount(a: Partial<EngageActivityView>, opts: { host?: FakeHost; meKey?: string; live?: boolean } = {}) {
  const view = opts.live === false ? emptyView({ activities: [activityView(a)] }) : liveView({ activities: [activityView(a)] });
  const host = opts.host ?? fakeHost(view);
  const editor = fakeEditor();
  const onEdit = vi.fn();
  const onAnswer = vi.fn();
  const onSessionStarted = vi.fn();
  out = render(
    <ActivityOverlay editor={editor} host={host} meKey={opts.meKey ?? "someone-else"} onEdit={onEdit} onAnswer={onAnswer} onSessionStarted={onSessionStarted} />,
  );
  const el = out.host;
  const more = () => {
    click(el.querySelector('button[aria-haspopup="menu"]'));
    return el.querySelector<HTMLElement>('[role="menu"]')!;
  };
  return { host, editor, el, onEdit, onAnswer, onSessionStarted, more };
}

const labels = (menu: HTMLElement) => [...menu.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent!.trim());

describe("ActivityOverlay", () => {
  it("draft: Start and Edit; menu has Edit, Duplicate, Delete", () => {
    const { el, host, onEdit, more } = mount({ state: "draft" });
    click(byText(el, "Start"));
    expect(host.start).toHaveBeenCalledWith("shape:act1");
    click(byText(el, "Edit"));
    expect(onEdit).toHaveBeenCalledWith("shape:act1");
    expect(labels(more())).toEqual(["Edit", "Duplicate", "Delete"]);
  });

  it("open: Stop and Hide results (toggles aria-pressed)", () => {
    const { el, host } = mount({ state: "open", respondents: 2 });
    click(byText(el, "Stop"));
    expect(host.stop).toHaveBeenCalledWith("shape:act1");
    const hide = byText(el, "Hide results")!;
    expect(hide.getAttribute("aria-pressed")).toBe("false");
    click(hide);
    expect(host.setHidden).toHaveBeenCalledWith("shape:act1", true);
    act(() => host.setView(liveView({ activities: [activityView({ state: "open", hidden: true })] })));
    const show = byText(el, "Show results")!;
    expect(show.getAttribute("aria-pressed")).toBe("true");
    click(show);
    expect(host.setHidden).toHaveBeenLastCalledWith("shape:act1", false);
    expect(el.querySelector('[role="status"]')!.textContent).toBe("2 answers");
  });

  it("closed: Reopen, and the menu has Reset and Export to stickies", () => {
    const { el, more, host, editor } = mount({ state: "closed", respondents: 3 });
    expect(byText(el, "Reopen")).not.toBeNull();
    const menu = more();
    expect(labels(menu)).toEqual(["Edit", "Reset", "Export to stickies", "Download CSV", "Answer here"]);
    expect(byText(menu, "Answer here")!.hasAttribute("disabled")).toBe(true);
    click(byText(menu, "Export to stickies"));
    expect(host.exportStickies).toHaveBeenCalledWith("shape:act1");
    expect(editor.setSelection).toHaveBeenCalledWith(["shape:frame1"]);
  });

  it("the bar is described by the card's hidden description", () => {
    un.push(registerKind(testKind));
    const { el } = mount({ state: "draft" });
    const bar = el.querySelector<HTMLElement>(".ob-engage-bar")!;
    const id = bar.getAttribute("aria-describedby")!;
    expect(id).toBeTruthy();
    const d = el.querySelector(`[id="${id}"]`)!;
    expect(d.className).toBe("ob-engage-sr");
    expect(d.textContent).toContain("Q");
    expect(d.textContent).toContain("Draft.");
  });

  it("Start with an empty title is disabled", () => {
    const { el } = mount({ state: "draft", title: "" });
    expect((byText(el, "Start") as HTMLButtonElement).disabled).toBe(true);
  });

  it("Start on old-session results shows the confirm; Start and clear proceeds", () => {
    const { el, host } = mount({ state: "closed", oldSession: true, respondents: 4 });
    click(byText(el, "Reopen"));
    expect(host.start).not.toHaveBeenCalled();
    const dlg = el.querySelector('[role="alertdialog"]')!;
    expect(dlg.textContent).toContain("Start again? The current results on this card are cleared.");
    click(byText(dlg, "Start and clear"));
    expect(host.start).toHaveBeenCalledWith("shape:act1");
  });

  it("Reset shows the confirm", () => {
    const { el, more, host } = mount({ state: "closed", respondents: 4 });
    click(byText(more(), "Reset"));
    expect(host.reset).not.toHaveBeenCalled();
    const dlg = el.querySelector('[role="alertdialog"]')!;
    expect(dlg.textContent).toContain("Clear all answers? This cannot be undone.");
    click(byText(dlg, "Clear answers"));
    expect(host.reset).toHaveBeenCalledWith("shape:act1");
  });

  it('"Answer here" hidden for the session starter without presenterCanAnswer, shown for another user', () => {
    let m = mount({ state: "open" }, { meKey: LINK.by.key });
    expect(labels(m.more())).toEqual(["Download CSV"]);
    out!.unmount();
    out = null;
    m = mount({ state: "open", presenterCanAnswer: true }, { meKey: LINK.by.key });
    expect(labels(m.more())).toEqual(["Answer here", "Download CSV"]);
    out!.unmount();
    out = null;
    m = mount({ state: "open" }, { meKey: "other" });
    const menu = m.more();
    expect(labels(menu)).toEqual(["Answer here", "Download CSV"]);
    click(byText(menu, "Answer here"));
    expect(m.onAnswer).toHaveBeenCalled();
  });

  it("Start is disabled while the question is emptied in the editor (#88)", () => {
    const { el, host } = mount({ state: "draft" });
    const id = host.getView().activities[0]!.id;
    const start = () => el.querySelector<HTMLButtonElement>(`button[aria-label="Start activity: ${TITLE}"]`)!;
    expect(start().disabled).toBe(false);
    act(() => setEmptyTitle(id, true));
    expect(start().disabled).toBe(true);
    expect(start().title).toBe("Add a question");
    act(() => setEmptyTitle(id, false));
    expect(start().disabled).toBe(false);
  });

  it("a pinned matrix item is announced in a status region", () => {
    const { editor, el } = mount({});
    const status = () => [...el.querySelectorAll('[role="status"]')].map((x) => x.textContent);
    expect(status()).toContain("");
    out!.unmount();
    const ui = { cardPin: { id: "shape:act1", item: 0, label: "1. Dark mode · Effort 20 · Impact 80 · 2 answers" } };
    out = render(<ActivityOverlay editor={{ ...editor, getUi: () => ui } as never} host={fakeHost(liveView({ activities: [activityView({})] }))} meKey="x" onEdit={vi.fn()} onAnswer={vi.fn()} />);
    expect(out.host.textContent).toContain("Pinned 1. Dark mode · Effort 20 · Impact 80 · 2 answers. Esc clears.");
  });

  it("Start is disabled with the kind's reason while its form is invalid; the title reason wins (#121)", () => {
    const { el, host } = mount({ state: "draft" });
    const id = host.getView().activities[0]!.id;
    const start = () => el.querySelector<HTMLButtonElement>(`button[aria-label="Start activity: ${TITLE}"]`)!;
    act(() => setNotReady(id, "kind", "Fix the items"));
    expect(start().disabled).toBe(true);
    expect(start().title).toBe("Fix the items");
    act(() => setEmptyTitle(id, true));
    expect(start().title).toBe("Add a question");
    act(() => setEmptyTitle(id, false));
    expect(start().title).toBe("Fix the items");
    act(() => setNotReady(id, "kind", null));
    expect(start().disabled).toBe(false);
    expect(start().title).toBe("");
  });

  it("Reopen is disabled too while the editor holds invalid rows (#121)", () => {
    const { el, host } = mount({ state: "closed" });
    const id = host.getView().activities[0]!.id;
    const reopen = () => el.querySelector<HTMLButtonElement>(`button[aria-label="Reopen activity: ${TITLE}"]`)!;
    expect(reopen().disabled).toBe(false);
    act(() => setNotReady(id, "kind", "Fix the items"));
    expect(reopen().disabled).toBe(true);
    expect(reopen().title).toBe("Fix the items");
    act(() => setNotReady(id, "kind", null));
    expect(reopen().disabled).toBe(false);
  });

  it("aria-labels include the title", () => {
    const { el } = mount({ state: "draft" });
    expect(el.querySelector(`button[aria-label="Start activity: ${TITLE}"]`)).not.toBeNull();
    expect(el.querySelector(`button[aria-label="Edit activity: ${TITLE}"]`)).not.toBeNull();
    expect(el.querySelector(`button[aria-label="More: ${TITLE}"]`)).not.toBeNull();
  });

  it("Start with no live session tells the app to open the Engage panel", async () => {
    const { el, host, onSessionStarted } = mount({ state: "draft" }, { live: false });
    click(byText(el, "Start"));
    await flush();
    expect(host.start).toHaveBeenCalled();
    expect(onSessionStarted).toHaveBeenCalled();
  });

  it("Reveal only for kinds with toPublic, on closed cards", () => {
    un.push(registerKind({ ...testKind, kind: "testpub", toPublic: (d: never) => d }));
    let m = mount({ state: "closed", kind: "testpub" });
    click(byText(m.el, "Reveal"));
    expect(m.host.reveal).toHaveBeenCalledWith("shape:act1");
    out!.unmount();
    out = null;
    m = mount({ state: "open", kind: "testpub" });
    expect(byText(m.el, "Reveal")).toBeNull();
    out!.unmount();
    out = null;
    m = mount({ state: "closed", kind: "test" });
    expect(byText(m.el, "Reveal")).toBeNull();
  });

  it("shows at most 12 bars, selected first, and none for small cards", () => {
    const ids = Array.from({ length: 15 }, (_, i) => `shape:c${i}`);
    const editor = fakeEditor([...ids.map((id) => ({ id })), { id: "shape:tiny", w: 100 }]);
    editor.selection.add("shape:c14");
    const picked = pickOverlays(editor, [...ids, "shape:tiny"]);
    expect(picked).toHaveLength(MAX_OVERLAYS);
    expect(picked[0]).toBe("shape:c14");
    expect(picked).not.toContain("shape:tiny");
  });

  it("qa: Questions button with the review badge opens the manage panel; a second Q&A start asks first", () => {
    const host = fakeHost(
      liveView({
        activities: [
          activityView({ id: "shape:qa1", kind: "qa", state: "open", results: { session: "s", rev: 0, state: "open", hidden: false, respondents: 1, data: { counts: { pending: 2 } } } }),
          activityView({ id: "shape:qa2", kind: "qa", state: "draft", title: "Second" }),
        ],
      }),
    );
    const editor = fakeEditor([{ id: "shape:qa1" }, { id: "shape:qa2" }]);
    const onManage = vi.fn();
    out = render(<ActivityOverlay editor={editor} host={host} meKey="x" onEdit={vi.fn()} onAnswer={vi.fn()} onManage={onManage} />);
    const q = out.host.querySelector<HTMLElement>('button[aria-label^="Questions:"]')!;
    expect(q.textContent).toContain("2");
    click(q);
    expect(onManage).toHaveBeenCalledWith("shape:qa1");
    click(out.host.querySelector('button[aria-label="Start activity: Second"]'));
    expect(host.start).not.toHaveBeenCalled();
    const dlg = out.host.querySelector('[role="alertdialog"]')!;
    expect(dlg.textContent).toContain("Another Q&A is open. Close it and open this one?");
    click(byText(dlg, "Close and open"));
    expect(host.start).toHaveBeenCalledWith("shape:qa2");
  });

  it("qa: Next question on the bar only while this tab hosts; disabled with nothing to show next", () => {
    const snap = (data: unknown) => ({ session: "s", rev: 0, state: "open" as const, hidden: false, respondents: 1, data });
    const a = (data: unknown) => activityView({ id: "shape:qa1", kind: "qa", state: "open", results: snap(data) });
    const row = (id: string) => ({ id, text: "Q", votes: 0, at: 1 });
    const host = fakeHost(liveView({ activities: [a({ counts: {}, current: null, live: [row("Qa1aaaaaaaaaaaaa")], answered: [] })] }));
    const editor = fakeEditor([{ id: "shape:qa1" }]);
    out = render(<ActivityOverlay editor={editor} host={host} meKey="x" onEdit={vi.fn()} onAnswer={vi.fn()} />);
    const next = () => out!.host.querySelector<HTMLButtonElement>('button[aria-label^="Next question:"]');
    expect(next()!.disabled).toBe(false);
    click(next());
    expect(host.kindOp).toHaveBeenCalledWith("shape:qa1", { op: "next" });
    // The only live question is already shown.
    act(() => host.setView(liveView({ activities: [a({ counts: {}, current: row("Qa1aaaaaaaaaaaaa"), live: [row("Qa1aaaaaaaaaaaaa")], answered: [] })] })));
    expect(next()!.disabled).toBe(true);
    // A refused op shows a toast instead of throwing.
    act(() => host.setView(liveView({ activities: [a({ counts: {}, current: null, live: [row("Qa1aaaaaaaaaaaaa")], answered: [] })] })));
    host.kindOp.mockImplementation(() => {
      throw new Error("no live question to show");
    });
    click(next());
    expect(editor.toast).toHaveBeenCalled();
    // Another tab hosts: no button.
    act(() => host.setView(liveView({ hosting: false, activities: [a({ counts: {}, current: null, live: [row("Qa1aaaaaaaaaaaaa")], answered: [] })] })));
    expect(next()).toBeNull();
  });
});
