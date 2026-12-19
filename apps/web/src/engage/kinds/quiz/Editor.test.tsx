import { afterEach, describe, expect, it, vi } from "vitest";
import { QuizDef, type QuizDef as Def } from "@open-board/schema/engage";
import { click, render, type } from "../../../test/render";
import { editorKinds } from "../editor";
import { QuizEditor, clampSeconds, quizEditor } from "./Editor";

let un: (() => void) | null = null;
afterEach(() => {
  un?.();
  un = null;
});

function mount(start: Def = QuizDef.parse({ kind: "quiz", title: "Q", options: [{ text: "a" }, { text: "b" }], correct: [0] }), locked = false) {
  let def = start;
  const onChange = vi.fn((d: Def) => {
    def = d;
    r.rerender(<QuizEditor def={def} onChange={onChange} locked={locked} />);
  });
  const r = render(<QuizEditor def={def} onChange={onChange} locked={locked} />);
  un = r.unmount;
  const checks = () => [...r.host.querySelectorAll<HTMLInputElement>(".ob-quiz-correct input")];
  return { host: r.host, def: () => def, checks, onChange };
}

describe("QuizEditor", () => {
  it("is registered and hides the anonymous switch", () => {
    expect(editorKinds.get("quiz")).toBe(quizEditor);
    expect(quizEditor.hideCommon).toContain("anonymous");
  });
  it("toggles correct marks and reports problems", () => {
    const m = mount();
    click(m.checks()[1]!);
    expect(m.def().correct).toEqual([0, 1]);
    expect(m.host.textContent).toContain("Not every answer can be correct");
    click(m.checks()[0]!);
    click(m.checks()[1]!);
    expect(m.def().correct).toEqual([]);
    expect(m.host.textContent).toContain("Mark a correct answer");
  });
  it("keeps correct marks on the right answer while a row is empty", () => {
    const m = mount(QuizDef.parse({ kind: "quiz", title: "Q", options: [{ text: "A" }, { text: "B" }, { text: "C" }], correct: [2] }));
    click([...m.host.querySelectorAll("button")].find((b) => b.textContent === "+ Add answer"));
    click(m.host.querySelector('[aria-label="Remove answer A"]'));
    expect(m.checks().map((c) => c.checked)).toEqual([false, true, false]);
    type(m.host.querySelector('[aria-label="Answer C"]'), "D");
    expect(m.def().options.map((o) => o.text)).toEqual(["B", "C", "D"]);
    expect(m.def().correct).toEqual([1]);
  });
  it("caps at 6 answers", () => {
    const m = mount();
    for (let i = 0; i < 6; i++) {
      const add = [...m.host.querySelectorAll("button")].find((b) => b.textContent === "+ Add answer");
      if (add) click(add);
    }
    expect(m.host.querySelectorAll(".ob-quiz-edit li")).toHaveLength(6);
  });
  it("time limit clamps to 5..120; speed bonus needs a limit", () => {
    expect([clampSeconds(1), clampSeconds(500), clampSeconds(30.4)]).toEqual([5, 120, 30]);
    const m = mount();
    const box = (t: string) => [...m.host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].find((i) => i.parentElement?.textContent?.includes(t))!;
    click(box("Time limit"));
    expect(m.def().timeLimitSec).toBeNull();
    expect(box("Speed bonus").disabled).toBe(true);
  });
  it("locked: answers read-only", () => {
    const m = mount(undefined, true);
    expect(m.checks().every((c) => c.disabled)).toBe(true);
    expect(m.host.textContent).toContain("Reset the quiz to change answers.");
  });
});
