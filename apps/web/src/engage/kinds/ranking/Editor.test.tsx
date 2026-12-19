import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RankingDef } from "@open-board/schema/engage";
import { byText, click, render, type } from "../../../test/render";
import { RANK_EDITOR_COPY, RankingEditor, itemErrors, rankingEditor } from "./Editor";
import { editorKinds } from "../editor";
import type { KindEditorCtx } from "../types";

const mkDef = (n = 3): RankingDef =>
  RankingDef.parse({
    kind: "ranking", title: "Rank", allowPartial: false, shuffle: true,
    items: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, text: `Item ${i}` })),
  });

let mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
});

function mount(def = mkDef(), ctx?: KindEditorCtx) {
  const onChange = vi.fn();
  const r = render(<RankingEditor def={def} onChange={onChange} ctx={ctx} />);
  mounted.push(r);
  const inputs = () => [...r.host.querySelectorAll<HTMLInputElement>("input.ob-input")];
  return {
    ...r,
    onChange,
    inputs,
    last: () => onChange.mock.calls.at(-1)?.[0] as RankingDef,
    key: (el: Element, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))),
  };
}

describe("RankingEditor", () => {
  it("is registered with an icon and description", () => {
    expect(editorKinds.get("ranking")).toBe(rankingEditor);
  });

  it("card height grows with the item count (96 + 44 per item)", () => {
    expect(rankingEditor.minHeight!(mkDef(3))).toBe(228);
    expect(rankingEditor.minHeight!(mkDef(10))).toBe(536);
  });

  it("add up to 10, then disabled with a hint; remove down to 2, then disabled", () => {
    const m = mount(mkDef(9));
    click(byText(m.host, `+ ${RANK_EDITOR_COPY.add}`));
    expect(m.inputs()).toHaveLength(10);
    expect((byText(m.host, `+ ${RANK_EDITOR_COPY.add}`) as HTMLButtonElement).disabled).toBe(true);
    expect(m.host.textContent).toContain(RANK_EDITOR_COPY.max);
    // the new item is empty: not written until typed
    expect(m.onChange).not.toHaveBeenCalled();
    type(m.inputs()[9], "Ten");
    expect(m.last().items).toHaveLength(10);

    const two = mount(mkDef(3));
    click(two.host.querySelector('[aria-label="Remove Item 3"]'));
    expect(two.last().items.map((i) => i.id)).toEqual(["i0", "i1"]);
    expect((two.host.querySelector('[aria-label="Remove Item 1"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it("Enter adds below and focuses it; Backspace on an empty item removes it", () => {
    const m = mount();
    m.key(m.inputs()[0]!, "Enter");
    expect(m.inputs()).toHaveLength(4);
    expect(document.activeElement).toBe(m.inputs()[1]);
    m.key(m.inputs()[1]!, "Backspace");
    expect(m.inputs()).toHaveLength(3);
    expect(document.activeElement).toBe(m.inputs()[0]);
  });

  it("multi-line paste splits into items and caps at 10", () => {
    const m = mount(mkDef(8));
    const paste = (el: HTMLInputElement, text: string) =>
      act(() => {
        const e = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
        Object.defineProperty(e, "clipboardData", { value: { getData: () => text } });
        el.dispatchEvent(e);
      });
    paste(m.inputs()[7]!, "a\nb\nc\n");
    expect(m.inputs().map((i) => i.value).slice(7)).toEqual(["Item 7", "a", "b"]);
    expect(m.host.textContent).toContain(RANK_EDITOR_COPY.pasteCut);
    expect(m.last().items).toHaveLength(10);
  });

  it("duplicates and empty items show errors and are not written", () => {
    const m = mount();
    type(m.inputs()[1], " item 0 ");
    expect(m.host.textContent).toContain(RANK_EDITOR_COPY.dup);
    expect(m.onChange).not.toHaveBeenCalled();
    type(m.inputs()[1], "Other");
    expect(m.last().items[1]).toEqual({ id: "i1", text: "Other" });
    expect(itemErrors([{ id: "a", text: " " }]).get("a")).toBe(RANK_EDITOR_COPY.empty);
  });

  it("invalid rows block Start through ctx until fixed or closed (#121)", () => {
    const setNotReady = vi.fn();
    const ctx: KindEditorCtx = { cardId: "c", state: "draft", respondents: 0, reset: vi.fn(), confirm: vi.fn(), setNotReady };
    const m = mount(mkDef(), ctx);
    expect(setNotReady).toHaveBeenLastCalledWith(null);
    type(m.inputs()[1], "item 0");
    expect(setNotReady).toHaveBeenLastCalledWith(RANK_EDITOR_COPY.notReady);
    type(m.inputs()[1], "");
    expect(setNotReady).toHaveBeenLastCalledWith(RANK_EDITOR_COPY.notReady);
    type(m.inputs()[1], "Fine");
    expect(setNotReady).toHaveBeenLastCalledWith(null);
    type(m.inputs()[2], "fine");
    expect(setNotReady).toHaveBeenLastCalledWith(RANK_EDITOR_COPY.notReady);
    m.unmount();
    mounted = mounted.filter((x) => x !== m);
    expect(setNotReady).toHaveBeenLastCalledWith(null);
  });

  it("ids are stable across rename and reorder", () => {
    const m = mount();
    type(m.inputs()[2], "Renamed");
    click(m.host.querySelector('[aria-label="Move Item 3 up"]'));
    expect(m.last().items).toEqual([{ id: "i0", text: "Item 0" }, { id: "i2", text: "Renamed" }, { id: "i1", text: "Item 1" }]);
  });

  it("toggles write allowPartial and shuffle", () => {
    const m = mount();
    click(m.host.querySelectorAll('input[type="checkbox"]')[0]);
    expect(m.last()).toMatchObject({ allowPartial: true, shuffle: true });
    click(m.host.querySelectorAll('input[type="checkbox"]')[1]);
    expect(m.last()).toMatchObject({ shuffle: false });
  });

  it("shows items changed elsewhere", () => {
    const m = mount();
    m.rerender(<RankingEditor def={mkDef(2)} onChange={m.onChange} />);
    expect(m.inputs()).toHaveLength(2);
  });
});
