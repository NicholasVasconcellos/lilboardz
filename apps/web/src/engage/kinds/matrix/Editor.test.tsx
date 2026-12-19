import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatrixDef, matrixKind } from "@open-board/schema/engage";
import { byText, click, render, type } from "../../../test/render";
import { editorKinds } from "../editor";
import { MatrixEditor } from "./Editor";

const def = (over: Partial<MatrixDef> = {}): MatrixDef => ({ ...MatrixDef.parse(matrixKind.examples.def), ...over });
let mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
});

function mount(d = def()) {
  const onChange = vi.fn();
  const r = render(<MatrixEditor def={d} onChange={onChange} />);
  mounted.push(r);
  const el = r.host;
  const input = (label: string) => el.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  return { el, onChange, input, last: () => onChange.mock.calls.at(-1)?.[0] as MatrixDef | undefined };
}

function select(el: HTMLSelectElement, value: string) {
  act(() => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("MatrixEditor", () => {
  it("is registered with an icon", () => {
    expect(editorKinds.get("matrix")?.description).toMatch(/two axes/);
  });

  it("preset fills axes and quadrant labels", () => {
    const m = mount();
    select(m.el.querySelector("#ob-mx-preset")!, "risk");
    expect(m.last()).toMatchObject({ preset: "risk", x: { name: "Likelihood" }, quadrants: { tr: "Act now" } });
    expect(MatrixDef.safeParse(m.last()).success).toBe(true);
  });

  it("editing a label switches to custom; choosing a preset then asks first", () => {
    const m = mount();
    type(m.input("Top left quadrant label"), "Do now");
    expect(m.last()).toMatchObject({ preset: "custom", quadrants: { tl: "Do now" } });
    select(m.el.querySelector("#ob-mx-preset")!, "investment");
    expect(m.el.textContent).toContain("Replace your axis and quadrant labels?");
    click(byText(m.el, "Keep mine"));
    expect(m.last()!.quadrants.tl).toBe("Do now");
    select(m.el.querySelector("#ob-mx-preset")!, "investment");
    click(byText(m.el, "Replace"));
    expect(m.last()).toMatchObject({ preset: "investment", quadrants: { tl: "Bargains" } });
  });

  it("add stops at 10; empty rows are not saved; remove and reorder keep ids", () => {
    const m = mount();
    const ids = def().items.map((i) => i.id);
    for (let i = 0; i < 7; i++) click(byText(m.el, "+ Add item"));
    expect((byText(m.el, "+ Add item") as HTMLButtonElement).disabled).toBe(true);
    expect(m.el.textContent).toContain("10 items is the limit");
    type(m.input("Item 4"), "Fourth");
    expect(m.last()!.items.map((i) => i.text)).toEqual(["Dark mode", "Offline export", "Templates", "Fourth"]);
    click(m.el.querySelector('[aria-label="Move item 1 down"]'));
    expect(m.last()!.items.slice(0, 2).map((i) => i.id)).toEqual([ids[1], ids[0]]);
    click(m.el.querySelector('[aria-label="Remove item 1"]'));
    expect(m.last()!.items.map((i) => i.id).slice(0, 2)).toEqual([ids[0], ids[2]]);
  });

  it("validation: no items, empty axis name", () => {
    const m = mount(def({ items: [{ id: "only01", text: "Only", color: "blue" }] }));
    type(m.input("Item 1"), "  ");
    expect(m.el.textContent).toContain("Add at least one item");
    expect(m.onChange).not.toHaveBeenCalled();
    type(m.input("Item 1"), "Back");
    type(m.input("X axis name"), "");
    expect(m.el.textContent).toContain("Name both axes");
  });

  it("changing axes warns about earlier answers; labels edited while asking close the prompt", () => {
    const m = mount();
    expect(m.el.textContent).not.toContain("used the old axes");
    select(m.el.querySelector("#ob-mx-preset")!, "risk");
    expect(m.el.textContent).toContain("used the old axes");
    type(m.input("Top left quadrant label"), "Mine");
    select(m.el.querySelector("#ob-mx-preset")!, "alignment");
    expect(m.el.textContent).toContain("Replace your axis");
    type(m.input("Top right quadrant label"), "Also mine");
    expect(m.el.textContent).not.toContain("Replace your axis");
  });

  it("toggles", () => {
    const m = mount();
    const boxes = m.el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    click(boxes[0]);
    expect(m.last()!.showSpread).toBe(false);
    click(boxes[1]);
    expect(m.last()!.requireAll).toBe(true);
  });

  it("typing a label back to the preset's text returns to that preset", () => {
    const m = mount();
    const tl = m.input("Top left quadrant label").value;
    type(m.input("Top left quadrant label"), "Do now");
    expect(m.last()!.preset).toBe("custom");
    type(m.input("Top left quadrant label"), tl);
    expect(m.last()!.preset).toBe(def().preset);
    expect(m.el.querySelector<HTMLSelectElement>("#ob-mx-preset")!.value).toBe(def().preset);
  });

  it("empty item rows survive a def change to fields the form doesn't own", () => {
    const onChange = vi.fn();
    const r = render(<MatrixEditor def={def()} onChange={onChange} />);
    mounted.push(r);
    click(byText(r.host, "+ Add item"));
    const rows = () => r.host.querySelectorAll(".ob-mx-ed-items li").length;
    const n = rows();
    r.rerender(<MatrixEditor def={def({ title: "New question", anonymous: false })} onChange={onChange} />);
    expect(rows()).toBe(n);
    // Owned fields changed elsewhere still replace the form.
    r.rerender(<MatrixEditor def={def({ title: "New question", requireAll: true })} onChange={onChange} />);
    expect(rows()).toBe(def().items.length);
  });

  it("a def changed elsewhere replaces the form", () => {
    const onChange = vi.fn();
    const r = render(<MatrixEditor def={def()} onChange={onChange} />);
    mounted.push(r);
    r.rerender(<MatrixEditor def={def({ items: [{ id: "new001", text: "Remote", color: "red" }] })} onChange={onChange} />);
    expect(r.host.querySelector<HTMLInputElement>('[aria-label="Item 1"]')!.value).toBe("Remote");
  });
});
