import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createShapeId, type ShapeOf } from "@open-board/schema";
import { aggregateWords, wordcloudKind, type WordCloudDef } from "@open-board/schema/engage";
import { BoardStore } from "../../../app/store";
import type { Editor } from "../../../app/engine/editor";
import { ActivityEditor } from "../../../app/ui/engage/ActivityEditor";
import { activityView, fakeHost, liveView } from "../../../app/ui/engage/fakeHost";
import { byText, click, render } from "../../../test/render";

let out: ReturnType<typeof render> | null = null;
afterEach(() => {
  out?.unmount();
  out = null;
});

function setup(over: Partial<WordCloudDef> = {}, lists: string[][] = [["Team", "fun"], ["team"], ["teamwork", "fun"], ["xyz"]]) {
  const store = new BoardStore("test-board", { persist: false });
  const id = createShapeId();
  const def = { ...wordcloudKind.defaults(), ...over };
  const data = aggregateWords(def, lists.map((w, i) => ({ key: `p${i}`, env: { data: { words: w } } })));
  store.put([
    {
      id, type: "activity", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 480, h: 360, def },
      results: { session: "sess1", rev: 0, state: "closed", hidden: false, respondents: lists.length, data },
    } as ShapeOf<"activity">,
  ]);
  store.undoManager.clear();
  const editor = { store, toast: vi.fn() } as unknown as Editor;
  const host = fakeHost(liveView({ activities: [activityView({ id, state: "closed", respondents: lists.length })] }));
  out = render(<ActivityEditor editor={editor} host={host} id={id} onClose={vi.fn()} />);
  const cur = () => (store.getShape(id) as ShapeOf<"activity">).props.def as WordCloudDef;
  return { store, id, el: out.host, def: cur };
}
const button = (el: HTMLElement, label: string) => el.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!;

describe("word cloud editor", () => {
  it("steppers write maxPerPerson and maxWords within limits", () => {
    const { el, def } = setup();
    click(button(el, "More: Words per person"));
    expect(def().maxPerPerson).toBe(4);
    click(button(el, "Fewer: Words shown"));
    click(button(el, "Fewer: Words shown"));
    click(button(el, "Fewer: Words shown"));
    click(button(el, "Fewer: Words shown"));
    expect(def().maxWords).toBe(10);
    expect((button(el, "Fewer: Words shown") as HTMLButtonElement).disabled).toBe(true);
  });

  it("lists words with counts; Hide writes def.hidden and announces; undo reverts", () => {
    const { el, def, store } = setup();
    const rows = [...el.querySelectorAll(".ob-wc-table tbody tr")].map((r) => r.textContent);
    expect(rows).toEqual(["fun2Hide", "Team2Hide", "teamwork1Hide", "xyz1Hide"]);
    click(button(el, "Hide xyz"));
    expect(def().hidden).toEqual(["xyz"]);
    expect(el.textContent).toContain("Hidden: xyz");
    expect(el.textContent).toContain("Hidden words");
    act(() => store.undo());
    expect(def().hidden).toEqual([]);
  });

  it("ticking two and Merge merges into the higher count", () => {
    const { el, def } = setup();
    click(el.querySelector('input[aria-label="Select teamwork"]'));
    click(el.querySelector('input[aria-label="Select Team"]'));
    click(byText(el, "Merge 2 words"));
    expect(def().merges).toEqual([{ from: "teamwork", into: "team" }]);
    expect(el.textContent).toContain("Merged 2 words into Team");
  });

  it("un-hide and un-merge from the lists", () => {
    const { el, def } = setup({ hidden: ["bad"], merges: [{ from: "a", into: "b" }] });
    click(button(el, "Show bad again"));
    expect(def().hidden).toEqual([]);
    click(button(el, "Undo merge of a"));
    expect(def().merges).toEqual([]);
  });

  it("words render as text, never HTML", () => {
    const { el } = setup({}, [["<img src=x onerror=alert(1)>"]]);
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("a stored def missing kind fields (script or peer) gets defaults instead of crashing", () => {
    const { store, id, el, def } = setup();
    act(() => store.update(id, { props: { def: { kind: "wordcloud", title: "Bare" } } }));
    expect(el.textContent).toContain("Words per person");
    click(button(el, "More: Words per person"));
    expect(def().maxPerPerson).toBe(4);
    expect(def().hidden).toEqual([]);
  });
});
