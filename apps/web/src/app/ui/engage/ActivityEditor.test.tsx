import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createShapeId, type ShapeOf } from "@open-board/schema";
import { MAX_ACTIVITY_TITLE, registerKind } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { BoardStore } from "../../store";
import type { Editor } from "../../engine/editor";
import { editorKinds } from "../../../engage/kinds/editor";
import { testEditor } from "../../../engage/kinds/test/Editor";
import { byText, click, render, type } from "../../../test/render";
import { ActivityEditor } from "./ActivityEditor";
import { isEmptyTitle, notReadyReason, setNotReady } from "./notReady";
import { activityView, fakeHost, liveView } from "./fakeHost";

const un: Array<() => void> = [];
beforeAll(() => {
  un.push(registerKind(testKind), editorKinds.register(testEditor));
});
afterAll(() => un.forEach((u) => u()));

let out: ReturnType<typeof render> | null = null;
afterEach(() => {
  out?.unmount();
  out = null;
});

function setup(state: "draft" | "closed" = "draft", respondents = 0) {
  const store = new BoardStore("test-board", { persist: false });
  const id = createShapeId();
  store.put([
    {
      id, type: "activity", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 480, h: 360, def: { kind: "test", title: "Pick one", anonymous: true, hideResults: false, presenterCanAnswer: false } },
    } as ShapeOf<"activity">,
  ]);
  store.undoManager.clear();
  const editor = { store, toast: vi.fn() } as unknown as Editor;
  const host = fakeHost(liveView({ activities: [activityView({ id, state, respondents })] }));
  const onClose = vi.fn();
  out = render(<ActivityEditor editor={editor} host={host} id={id} onClose={onClose} />);
  const def = () => (store.getShape(id) as ShapeOf<"activity">).props.def as Record<string, unknown>;
  return { store, id, el: out.host, def, onClose };
}

describe("ActivityEditor", () => {
  it("typing the question updates props.def.title (cleaned, capped); empty shows Add a question", () => {
    const { el, def, store } = setup();
    const q = el.querySelector("textarea")!;
    expect(q.value).toBe("Pick one");
    act(() => q.focus());
    type(q, "  Where\u0007 should we go?  ");
    expect(def().title).toBe("Where should we go?");
    type(q, "x".repeat(MAX_ACTIVITY_TITLE + 50));
    expect(def().title).toBe("x".repeat(MAX_ACTIVITY_TITLE));
    type(q, "   ");
    expect(el.textContent).toContain("Add a question");
    expect(def().title).toBe("x".repeat(MAX_ACTIVITY_TITLE)); // never stores an invalid def
    type(q, "Done?");
    expect(el.textContent).not.toContain("Add a question");
    act(() => q.blur());
    // The whole edit is one undo step.
    act(() => store.undo());
    expect(def().title).toBe("Pick one");
  });

  it("the three checkboxes write anonymous, hideResults, presenterCanAnswer (one undo step each)", () => {
    const { el, def, store } = setup();
    const box = (label: string) => [...el.querySelectorAll("label")].find((l) => l.textContent!.trim() === label)!.querySelector("input")!;
    expect(el.textContent).toContain("Names are not saved with answers. Each device still has a random id in the session data.");
    click(box("Anonymous answers"));
    expect(def().anonymous).toBe(false);
    click(box("Hide results until I show them"));
    expect(def().hideResults).toBe(true);
    click(box("I can answer too"));
    expect(def().presenterCanAnswer).toBe(true);
    act(() => store.undo());
    expect(def().presenterCanAnswer).toBe(false);
    expect(def().hideResults).toBe(true);
  });

  it("kind form: each button click is its own undo step; text after a click starts a new step", () => {
    const Buttons = ({ def, onChange }: { def: { title: string }; onChange(d: unknown): void }) => (
      <div>
        <button type="button" onClick={() => onChange({ ...def, title: "A" })}>A</button>
        <button type="button" onClick={() => onChange({ ...def, title: "B" })}>B</button>
        <input className="kind-text" value={def.title} onChange={(e) => onChange({ ...def, title: e.target.value })} />
      </div>
    );
    const undo = editorKinds.register({ ...testEditor, Editor: Buttons as never });
    try {
      const { el, def, store } = setup();
      const btn = (t: string) => byText(el.querySelector(".ob-engage-kind-fields")!, t)!;
      // No focus at all (Safari): two clicks, two steps.
      click(btn("A"));
      click(btn("B"));
      expect(def().title).toBe("B");
      act(() => store.undo());
      expect(def().title).toBe("A");
      act(() => store.undo());
      expect(def().title).toBe("Pick one");
      // Focused button, then the text field inside the same form (Chrome): typing is a new step.
      act(() => btn("A").focus());
      click(btn("A"));
      const input = el.querySelector<HTMLInputElement>(".kind-text")!;
      act(() => input.focus());
      type(input, "Typed one");
      type(input, "Typed two");
      act(() => input.blur());
      expect(def().title).toBe("Typed two");
      act(() => store.undo());
      expect(def().title).toBe("A");
    } finally {
      undo();
      editorKinds.register(testEditor);
    }
  });

  it("kind minHeight: an edit that raises it grows a shorter card in the same step; never shrinks", () => {
    const Buttons = ({ def, onChange }: { def: { title: string }; onChange(d: unknown): void }) => (
      <div>
        <button type="button" onClick={() => onChange({ ...def, title: "Big" })}>Big</button>
        <button type="button" onClick={() => onChange({ ...def, title: "Small" })}>Small</button>
      </div>
    );
    const undo = editorKinds.register({ ...testEditor, Editor: Buttons as never, minHeight: (d: { title?: string }) => (d.title === "Big" ? 500 : 100) });
    try {
      const { el, id, def, store } = setup();
      const h = () => (store.getShape(id) as ShapeOf<"activity">).props.h;
      const btn = (t: string) => byText(el.querySelector(".ob-engage-kind-fields")!, t)!;
      click(btn("Big"));
      expect(h()).toBe(500);
      click(btn("Small"));
      expect(h()).toBe(500);
      act(() => store.undo());
      act(() => store.undo());
      expect(def().title).toBe("Pick one");
      expect(h()).toBe(360);
    } finally {
      undo();
      editorKinds.register(testEditor);
    }
  });

  it("renders the kind's Editor; no warning on a draft", () => {
    const { el } = setup();
    expect(el.querySelector(".ob-engage-test-note")).not.toBeNull();
    expect(el.textContent).not.toContain("This activity has answers.");
  });

  it("warning text when closed with answers; Done closes", () => {
    const { el, onClose } = setup("closed", 3);
    expect(el.textContent).toContain(
      "This activity has answers. Changes to the question do not change answers already given. Reset to start clean.",
    );
    click(byText(el, "Done"));
    expect(onClose).toHaveBeenCalled();
  });

  it("orders the common fields as in the plan", () => {
    const { el } = setup();
    const text = el.textContent!;
    const at = (s: string) => text.indexOf(s);
    expect(at("Question")).toBeLessThan(at("Test activity: people pick"));
    expect(at("Test activity: people pick")).toBeLessThan(at("Anonymous answers"));
    expect(at("Anonymous answers")).toBeLessThan(at("Hide results until I show them"));
    expect(at("Hide results until I show them")).toBeLessThan(at("I can answer too"));
  });

  it("an emptied question marks the card so Start stays disabled until fixed or closed (#88)", () => {
    const { el, id } = setup();
    const q = el.querySelector("textarea")!;
    act(() => q.focus());
    type(q, "   ");
    expect(isEmptyTitle(id)).toBe(true);
    type(q, "Back");
    expect(isEmptyTitle(id)).toBe(false);
    type(q, "");
    expect(isEmptyTitle(id)).toBe(true);
    // Closing the editor drops the empty draft: the card keeps its saved question.
    act(() => out!.unmount());
    out = null;
    expect(isEmptyTitle(id)).toBe(false);
  });

  it("closing the editor clears the kind form's Start block (#121)", () => {
    const { id } = setup();
    act(() => setNotReady(id, "kind", "Fix the items"));
    expect(notReadyReason(id)).toBe("Fix the items");
    act(() => out!.unmount());
    out = null;
    expect(notReadyReason(id)).toBeNull();
  });

  it("switching cards while the panel stays open re-checks the new card's ranking rows (#121)", () => {
    const store = new BoardStore("test-board", { persist: false });
    const [a, b] = [createShapeId(), createShapeId()];
    // b is a copy of a: same item ids and text.
    const def = { kind: "ranking", title: "Rank", anonymous: true, hideResults: false, presenterCanAnswer: false, allowPartial: false, shuffle: true,
      items: [{ id: "i0", text: "One" }, { id: "i1", text: "Two" }, { id: "i2", text: "Three" }] };
    store.put([a, b].map((id, i) => ({
      id, type: "activity", parentId: "page:main", index: `a${i + 1}`, x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 480, h: 360, def },
    }) as ShapeOf<"activity">));
    const editor = { store, toast: vi.fn() } as unknown as Editor;
    const host = fakeHost(liveView({ activities: [activityView({ id: a, state: "draft" }), activityView({ id: b, state: "draft" })] }));
    out = render(<ActivityEditor editor={editor} host={host} id={a} onClose={vi.fn()} />);
    const items = () => [...out!.host.querySelectorAll<HTMLInputElement>(".ob-rank-editor input.ob-input")];
    type(items()[1]!, "one");
    expect(notReadyReason(a)).toBe("Fix the items");
    out.rerender(<ActivityEditor editor={editor} host={host} id={b} onClose={vi.fn()} />);
    expect(notReadyReason(a)).toBeNull();
    // b's saved rows are valid: the form shows them and Start isn't blocked.
    expect(items().map((x) => x.value)).toEqual(["One", "Two", "Three"]);
    expect(notReadyReason(b)).toBeNull();
    type(items()[2]!, "two");
    expect(notReadyReason(b)).toBe("Fix the items");
  });
});
