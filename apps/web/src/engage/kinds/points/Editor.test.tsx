import { afterEach, describe, expect, it, vi } from "vitest";
import { PointsDef, type PointsDef as Def } from "@open-board/schema/engage";
import { byText, click, render, type } from "../../../test/render";
import { editorKinds } from "../editor";
import { POINTS_EDITOR_COPY, PointsEditor, pointsEditor, rebaseRows } from "./Editor";

const base = (): Def =>
  PointsDef.parse({ kind: "points", title: "Q", items: [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }] });

let un: (() => void) | null = null;
afterEach(() => {
  un?.();
  un = null;
});

/** Mounts the editor and feeds each change back in, like the board store does. */
function mount(start = base(), locked = false) {
  let def = start;
  const onChange = vi.fn((d: Def) => {
    def = d;
    r.rerender(<PointsEditor def={def} onChange={onChange} locked={locked} />);
  });
  const r = render(<PointsEditor def={def} onChange={onChange} locked={locked} />);
  un = r.unmount;
  const btn = (label: string) => r.host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  /** A def change from elsewhere (another user). */
  const rerender = (d: Def) => {
    def = d;
    r.rerender(<PointsEditor def={def} onChange={onChange} locked={locked} />);
  };
  return { host: r.host, onChange, def: () => def, btn, rerender };
}

describe("PointsEditor", () => {
  it("is registered", () => {
    expect(editorKinds.get("points")).toBe(pointsEditor);
  });

  it("adds up to 10 items, removes down to 2", () => {
    const m = mount();
    const add = () => byText(m.host, "Add item") as HTMLButtonElement;
    for (let i = 0; i < 7; i++) click(add());
    expect(m.def().items).toHaveLength(10);
    expect(add().disabled).toBe(true);
    for (let i = 0; i < 8; i++) click(m.btn("Remove item 1"));
    expect(m.def().items).toHaveLength(2);
    expect(m.btn("Remove item 1").disabled).toBe(true);
  });

  it("reorder keeps ids and colours", () => {
    const m = mount();
    click(m.btn("Move item 1 down"));
    expect(m.def().items.map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(m.def().items[1]).toMatchObject({ id: "a", color: "blue" });
  });

  it("duplicate names and an out-of-range total show messages and are not saved", () => {
    const m = mount();
    type(m.host.querySelector('input[aria-label="Item 2"]'), "a");
    expect(m.host.textContent).toContain(POINTS_EDITOR_COPY.dup);
    expect(m.def().items[1]!.text).toBe("B");
    type(m.host.querySelector('input[aria-label="Item 2"]'), "Bee");
    expect(m.def().items[1]!.text).toBe("Bee");
    type(m.host.querySelector("#ob-points-total"), "5");
    expect(m.host.textContent).toContain(POINTS_EDITOR_COPY.total);
    expect(m.def().total).toBe(100);
  });

  it("error messages are tied to the inputs with aria-describedby", () => {
    const m = mount();
    const item = (n: number) => m.host.querySelector<HTMLInputElement>(`input[aria-label="Item ${n}"]`)!;
    expect(item(2).getAttribute("aria-describedby")).toBeNull();
    type(item(2), "a");
    const msg = document.getElementById(item(2).getAttribute("aria-describedby")!);
    expect(msg?.textContent).toBe(POINTS_EDITOR_COPY.dup);
    expect(item(1).getAttribute("aria-invalid")).toBe("true");
    expect(item(2).getAttribute("aria-invalid")).toBe("true");
    expect(item(3).getAttribute("aria-invalid")).toBe("false");
    const total = m.host.querySelector<HTMLInputElement>("#ob-points-total")!;
    expect(total.getAttribute("aria-describedby")).toBeNull();
    type(total, "5");
    expect(document.getElementById(total.getAttribute("aria-describedby")!)?.textContent).toBe(POINTS_EDITOR_COPY.total);
  });

  it("a remote edit while a row has an error is merged into the local rows", () => {
    const m = mount();
    const item = (n: number) => m.host.querySelector<HTMLInputElement>(`input[aria-label="Item ${n}"]`)!;
    type(item(2), "");
    expect(m.host.textContent).toContain(POINTS_EDITOR_COPY.empty);
    // Another user renames C and removes nothing; the board def changes under the open editor.
    const remote = PointsDef.parse({ ...m.def(), items: [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "Sea" }] });
    m.rerender(remote);
    expect([item(1).value, item(2).value, item(3).value]).toEqual(["A", "", "Sea"]);
    type(item(2), "Bee");
    expect(m.def().items.map((i) => i.text)).toEqual(["A", "Bee", "Sea"]);
  });

  it("rebaseRows: local changes win, remote changes and removals apply, local additions stay", () => {
    const base = [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }];
    const local = [{ id: "a", text: "A2" }, { id: "b", text: "B" }, { id: "n", text: "" }];
    const next = [{ id: "a", text: "A" }, { id: "b", text: "B3", color: "red" as const }, { id: "d", text: "D" }];
    expect(rebaseRows(base, local, next)).toEqual([
      { id: "a", text: "A2" },
      { id: "b", text: "B3", color: "red" },
      { id: "d", text: "D" },
      { id: "n", text: "" },
    ]);
    // Removed locally (c) stays removed even if the remote kept it.
    expect(rebaseRows(base, local, base).map((r) => r.id)).toEqual(["a", "b", "n"]);
  });

  it("lowering the total below the step lowers the step", () => {
    const m = mount({ ...base(), step: 50 });
    type(m.host.querySelector("#ob-points-total"), "30");
    expect(m.def()).toMatchObject({ total: 30, step: 25 });
  });

  it("locked: add, remove, total, step and must-use-all disabled; text still editable", () => {
    const m = mount(base(), true);
    expect((byText(m.host, "Add item") as HTMLButtonElement).disabled).toBe(true);
    expect(m.btn("Remove item 3").disabled).toBe(true);
    expect((m.host.querySelector("#ob-points-total") as HTMLInputElement).disabled).toBe(true);
    expect((m.host.querySelector("#ob-points-step") as HTMLSelectElement).disabled).toBe(true);
    expect((m.host.querySelector('input[type="checkbox"]') as HTMLInputElement).disabled).toBe(true);
    expect(m.host.textContent).toContain(POINTS_EDITOR_COPY.locked);
    type(m.host.querySelector('input[aria-label="Item 1"]'), "Alpha");
    expect(m.def().items[0]).toMatchObject({ id: "a", text: "Alpha" });
  });

  it("a stored def that does not parse shows a note instead of crashing", () => {
    const r = render(<PointsEditor def={{ kind: "points", title: "Q", items: "x" } as unknown as Def} onChange={vi.fn()} />);
    un = r.unmount;
    expect(r.host.textContent).toContain("can't be edited");
  });
});
