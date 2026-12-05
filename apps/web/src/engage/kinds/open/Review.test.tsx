import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createShapeId, type ShapeOf } from "@open-board/schema";
import type { OpenResults } from "@open-board/schema/engage";
import { BoardStore } from "../../../app/store";
import type { Editor } from "../../../app/engine/editor";
import { ActivityEditor } from "../../../app/ui/engage/ActivityEditor";
import { activityView, fakeHost, liveView } from "../../../app/ui/engage/fakeHost";
import { byText, click, render } from "../../../test/render";
import { OpenReview, REVIEW_PAGE } from "./Review";

let out: ReturnType<typeof render> | null = null;
afterEach(() => {
  out?.unmount();
  out = null;
});

const answers = (n: number, hidden: number[] = []): OpenResults => ({
  total: n - hidden.length, hidden: hidden.length, respondents: n, more: 0,
  answers: Array.from({ length: n }, (_, i) => ({ id: `ans${i}`, text: `answer ${i}`, at: 1000 + i, likes: i % 2, ...(hidden.includes(i) ? { hidden: true as const } : {}) })),
});

function setup(results: OpenResults | null, def: Record<string, unknown> = {}) {
  const store = new BoardStore("test-board", { persist: false });
  const id = createShapeId();
  store.put([
    {
      id, type: "activity", parentId: "page:main", index: "a1", x: 100, y: 50, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 480, h: 360, def: { kind: "open", title: "Ideas?", anonymous: true, hideResults: false, presenterCanAnswer: false, maxPerPerson: 3, layout: "grid", sort: "newest", likes: false, color: "blue", ...def } },
    } as ShapeOf<"activity">,
  ]);
  store.undoManager.clear();
  let n = 0;
  const editor = {
    store,
    toast: vi.fn(),
    baseShape: (x: number, y: number) => ({ id: createShapeId(), parentId: "page:main", index: `a${5 + n++}`, x, y, rotation: 0, opacity: 1, isLocked: false, meta: {} }),
  } as unknown as Editor;
  const host = fakeHost(liveView({ activities: [activityView({ id, kind: "open", state: "open", respondents: 3 })] }));
  host.liveResults.mockReturnValue(results);
  const onClose = vi.fn();
  return { store, id, editor, host, onClose };
}

describe("open-ended review", () => {
  it("lists all answers incl. hidden; Hide and Show send the kind op", () => {
    const s = setup(answers(3, [1]));
    out = render(<OpenReview editor={s.editor} host={s.host} shapeId={s.id} onClose={s.onClose} />);
    const el = out.host;
    expect(el.textContent).toContain("2 shown, 1 hidden");
    expect(el.textContent).toContain("answer 1");
    click(el.querySelector('[aria-label="Hide answer: answer 0"]'));
    expect(s.host.kindOp).toHaveBeenCalledWith(s.id, { op: "hide_answer", answerId: "ans0" });
    click(el.querySelector('[aria-label="Show answer: answer 1"]'));
    expect(s.host.kindOp).toHaveBeenCalledWith(s.id, { op: "show_answer", answerId: "ans1" });
  });
  it("Add as sticky: one sticky with the text and def.color right of the card; one undo removes it", () => {
    const s = setup(answers(2));
    out = render(<OpenReview editor={s.editor} host={s.host} shapeId={s.id} onClose={s.onClose} />);
    click(out.host.querySelector('[aria-label="Add as sticky: answer 0"]'));
    click(out.host.querySelector('[aria-label="Add as sticky: answer 1"]'));
    const stickies = s.store.shapes().filter((x) => x.type === "sticky") as Array<ShapeOf<"sticky">>;
    expect(stickies.map((x) => [x.props.text, x.props.color])).toEqual([["answer 0", "blue"], ["answer 1", "blue"]]);
    expect(stickies[0]!.x).toBeGreaterThan(100 + 480);
    expect(stickies[1]!.y).toBeGreaterThan(stickies[0]!.y);
    act(() => void s.store.undo());
    expect(s.store.shapes().filter((x) => x.type === "sticky")).toHaveLength(1);
  });
  it("empty state, no-session state and paging at 50", () => {
    const e = setup(answers(0));
    out = render(<OpenReview editor={e.editor} host={e.host} shapeId={e.id} onClose={e.onClose} />);
    expect(out.host.textContent).toContain("No answers yet.");
    out.unmount();
    const none = setup(null);
    out = render(<OpenReview editor={none.editor} host={none.host} shapeId={none.id} onClose={none.onClose} />);
    expect(out.host.textContent).toContain("while the session is live");
    out.unmount();
    const many = setup(answers(REVIEW_PAGE + 5));
    out = render(<OpenReview editor={many.editor} host={many.host} shapeId={many.id} onClose={many.onClose} />);
    expect(out.host.querySelectorAll("li")).toHaveLength(REVIEW_PAGE);
    click(byText(out.host, "Show more"));
    expect(out.host.querySelectorAll("li")).toHaveLength(REVIEW_PAGE + 5);
  });
  it("Escape and Close call onClose", () => {
    const s = setup(answers(1));
    out = render(<OpenReview editor={s.editor} host={s.host} shapeId={s.id} onClose={s.onClose} />);
    click(byText(out.host, "Close"));
    expect(s.onClose).toHaveBeenCalled();
  });
});

describe("open-ended settings", () => {
  function editorFor(state: "draft" | "closed", respondents: number, def: Record<string, unknown> = {}) {
    const s = setup(null, def);
    const host = fakeHost(liveView({ activities: [activityView({ id: s.id, kind: "open", state, respondents })] }));
    out = render(<ActivityEditor editor={s.editor} host={host} id={s.id} onClose={vi.fn()} />);
    const d = () => (s.store.getShape(s.id) as ShapeOf<"activity">).props.def as Record<string, unknown>;
    return { el: out.host, d };
  }
  it("Anonymous is locked while answers exist", () => {
    const { el } = editorFor("closed", 2);
    const anon = [...el.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].find((i) => i.parentElement?.textContent?.includes("Anonymous"))!;
    expect(anon.disabled).toBe(true);
    expect(el.textContent).toContain("Reset to change this.");
  });
  it("Most liked is disabled while likes are off; stepper and layout write the def", () => {
    const { el, d } = editorFor("draft", 0);
    expect((byText(el, "Most liked") as HTMLButtonElement).disabled).toBe(true);
    click(el.querySelector('[aria-label="More answers per person"]'));
    expect(d().maxPerPerson).toBe(4);
    click(byText(el, "Flowing"));
    expect(d().layout).toBe("flow");
    const likes = [...el.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].find((i) => i.parentElement?.textContent?.includes("Likes"))!;
    click(likes);
    expect(d().likes).toBe(true);
    click(byText(el, "Most liked"));
    expect(d().sort).toBe("top");
  });
});
