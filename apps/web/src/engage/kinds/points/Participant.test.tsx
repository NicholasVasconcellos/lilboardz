import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { PointsDef, aggregatePoints, type PointsDef as Def } from "@open-board/schema/engage";
import { byText, click, render } from "../../../test/render";
import { mountJoin } from "../../../join/testing";
import { classic } from "@open-board/schema/themes/classic";
import { dark } from "@open-board/schema/themes/dark";
import { PointsParticipant, PointsParticipantResults, pointsConfirmSend, pointsHelp, splitToResponse, swatch } from "./Participant";

const def = (over: Partial<Def> = {}): Def =>
  PointsDef.parse({
    kind: "points", title: "Where?",
    items: [{ id: "a", text: "Speed" }, { id: "b", text: "Mobile" }, { id: "c", text: "<b>x</b>" }],
    ...over,
  });

let cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.forEach((f) => f());
  cleanup = [];
});

function mount(d = def(), value: { points: Record<string, number> } | null = null, seed?: string) {
  const onChange = vi.fn();
  const r = render(<PointsParticipant def={d} value={value} onChange={onChange} disabled={false} seed={seed} />);
  cleanup.push(r.unmount);
  const plus = (item: string) => r.host.querySelector<HTMLButtonElement>(`button[aria-label^="Add"][aria-label$=" to ${item}"]`)!;
  const minus = (item: string) => r.host.querySelector<HTMLButtonElement>(`button[aria-label^="Remove"][aria-label$=" from ${item}"]`)!;
  const slider = (item: string) => r.host.querySelector<HTMLInputElement>(`input[type=range][aria-label="${item}"]`)!;
  const budget = () => r.host.querySelector(".ob-points-budget-text")!.textContent;
  return { ...r, onChange, plus, minus, slider, budget, last: () => onChange.mock.calls.at(-1)?.[0] };
}

const slide = (el: HTMLInputElement, v: number) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });

describe("PointsParticipant", () => {
  it("renders every item and the budget; markup in item text stays text", () => {
    const m = mount();
    expect(m.budget()).toBe("100 points left");
    expect(m.host.textContent).toContain("Speed");
    expect(m.host.textContent).toContain("<b>x</b>");
    expect(m.host.querySelector(".ob-points b")).toBeNull();
  });

  it("+ adds the step, - is disabled at 0, the last + adds only what is left", () => {
    const m = mount(def({ total: 25, step: 10 }));
    expect(m.minus("Speed").disabled).toBe(true);
    click(m.plus("Speed"));
    expect(m.budget()).toBe("15 points left");
    expect(m.last()).toEqual({ points: { a: 10 } });
    click(m.plus("Speed"));
    click(m.plus("Mobile"));
    expect(m.budget()).toBe("All 25 points placed");
    expect(m.last()).toEqual({ points: { a: 20, b: 5 } });
    expect(m.plus("Speed").disabled).toBe(true);
    click(m.minus("Mobile"));
    expect(m.last()).toEqual({ points: { a: 20 } });
  });

  it("slider is clamped to value + left", () => {
    const m = mount();
    slide(m.slider("Speed"), 70);
    slide(m.slider("Mobile"), 90);
    expect(m.last()).toEqual({ points: { a: 70, b: 30 } });
    expect(m.slider("Mobile").getAttribute("aria-valuetext")).toBe("30 of 100 points");
  });

  it("empty: null value and the 'at least 1' help", () => {
    const m = mount();
    expect(m.host.textContent).toContain("Place at least 1 point.");
    click(m.plus("Speed"));
    click(m.minus("Speed"));
    expect(m.last()).toBeNull();
  });

  it("must use all: null until the budget is placed, with the left count", () => {
    const m = mount(def({ mustSpendAll: true }));
    for (let i = 0; i < 7; i++) click(m.plus("Speed"));
    expect(m.last()).toBeNull();
    expect(m.host.textContent).toContain("Place all 100 points to send (30 left).");
    for (let i = 0; i < 3; i++) click(m.plus("Mobile"));
    expect(m.last()).toEqual({ points: { a: 70, b: 30 } });
  });

  it("not must-use-all with points left: valid, help says they stay unspent", () => {
    expect(pointsHelp(def(), 70)).toBe("You can send now. 30 points stay unspent.");
    expect(splitToResponse(def(), { a: 70, b: 0 })).toEqual({ points: { a: 70 } });
  });

  it("Change answer starts from the sent split; clear all empties it", () => {
    const m = mount(def(), { points: { a: 40, zz: 5 } });
    expect(m.budget()).toBe("60 points left");
    click(byText(m.host, "Clear all"));
    expect(m.budget()).toBe("100 points left");
    expect(m.last()).toBeNull();
  });

  it("def change under the draft drops removed items and re-reports", () => {
    const d = def();
    const m = mount(d);
    click(m.plus("Speed"));
    click(m.plus("Mobile"));
    const next = PointsDef.parse({ ...d, items: d.items.filter((i) => i.id !== "b") });
    m.rerender(<PointsParticipant def={next} value={null} onChange={m.onChange} disabled={false} />);
    expect(m.budget()).toBe("90 points left");
    expect(m.last()).toEqual({ points: { a: 10 } });
  });

  it("total dropping under the split clears it; a split that still fits is kept", () => {
    const d = def();
    const m = mount(d);
    for (let i = 0; i < 6; i++) click(m.plus("Speed"));
    expect(m.last()).toEqual({ points: { a: 60 } });
    m.rerender(<PointsParticipant def={PointsDef.parse({ ...d, total: 80 })} value={null} onChange={m.onChange} disabled={false} />);
    expect(m.budget()).toBe("20 points left");
    expect(m.last()).toEqual({ points: { a: 60 } });
    m.rerender(<PointsParticipant def={PointsDef.parse({ ...d, total: 50 })} value={null} onChange={m.onChange} disabled={false} />);
    expect(m.budget()).toBe("50 points left");
    expect(m.last()).toBeNull();
  });

  it("unsent split is kept in sessionStorage per seed and reported on restore", () => {
    sessionStorage.clear();
    const m = mount(def(), null, "k|act|0");
    click(m.plus("Speed"));
    click(m.plus("Mobile"));
    m.unmount();
    const again = mount(def(), null, "k|act|0");
    expect(again.budget()).toBe("80 points left");
    expect(again.last()).toEqual({ points: { a: 10, b: 10 } });
    expect(mount(def(), null, "k|act|1").budget()).toBe("100 points left");
    // A sent value (Change answer) wins over the draft.
    expect(mount(def(), { points: { c: 50 } }, "k|act|0").budget()).toBe("50 points left");
    // Corrupt, over-budget or unknown-only drafts are ignored.
    for (const bad of ["{", JSON.stringify({ a: 500 }), JSON.stringify({ a: 90, b: 90 }), JSON.stringify("x")]) {
      sessionStorage.setItem("lb-engage-points:bad", bad);
      const b = mount(def(), null, "bad");
      expect(b.budget()).toBe("100 points left");
      expect(b.onChange).not.toHaveBeenCalled();
    }
  });

  it("confirmSend asks only when points are left and spending all is optional", () => {
    expect(pointsConfirmSend(def(), { points: { a: 70 } })).toBe("30 points are left. Send anyway?");
    expect(pointsConfirmSend(def(), { points: { a: 99 } })).toBe("1 point is left. Send anyway?");
    expect(pointsConfirmSend(def(), { points: { a: 60, b: 40 } })).toBeNull();
    expect(pointsConfirmSend(def({ mustSpendAll: true }), { points: { a: 100 } })).toBeNull();
  });

  it("item colours follow the page's colour scheme (classic or dark palette)", () => {
    const real = globalThis.matchMedia;
    try {
      globalThis.matchMedia = ((q: string) => ({ matches: q.includes("dark") })) as never;
      expect(swatch("blue")).toEqual({ "--ob-points-c": dark.palette.blue.solid });
      globalThis.matchMedia = ((_q: string) => ({ matches: false })) as never;
      expect(swatch("blue")).toEqual({ "--ob-points-c": classic.palette.blue.solid });
    } finally {
      globalThis.matchMedia = real;
    }
    expect(dark.palette.blue.solid).not.toBe(classic.palette.blue.solid);
  });

  it("a11y: labels, valuetext and a polite status region", () => {
    const m = mount();
    expect(m.host.querySelector('button[aria-label="Add 10 points to Speed"]')).not.toBeNull();
    expect(m.host.querySelector('button[aria-label="Remove 10 points from Speed"]')).not.toBeNull();
    expect(m.slider("Speed").getAttribute("aria-valuetext")).toBe("0 of 100 points");
    const status = m.host.querySelector('[role="status"]')!;
    expect(status.getAttribute("aria-live")).toBe("polite");
  });

  it("results: ranked list with averages", () => {
    const d = def();
    const res = aggregatePoints(d, [{ key: "p1", env: { rev: 0, at: 1, data: { points: { b: 70, a: 30 } } } }]);
    const r = render(<PointsParticipantResults def={d} results={res} />);
    cleanup.push(r.unmount);
    const items = [...r.host.querySelectorAll("ol li")].map((li) => li.getAttribute("aria-label"));
    expect(items[0]).toBe("1. Mobile, 70 points on average");
    expect(items[1]).toBe("2. Speed, 30 points on average");
    expect(r.host.textContent).toContain("1 response");
    expect(r.host.querySelector(".ob-points-you")).toBeNull();
  });

  it("results: 'You: n' per item from the participant's own answer", () => {
    const d = def();
    const res = aggregatePoints(d, [{ key: "p1", env: { rev: 0, at: 1, data: { points: { b: 70, a: 30 } } } }]);
    const r = render(<PointsParticipantResults def={d} results={res} mine={{ points: { a: 30, b: 70 } }} />);
    cleanup.push(r.unmount);
    expect([...r.host.querySelectorAll(".ob-points-you")].map((e) => e.textContent)).toEqual(["You: 70", "You: 30", "You: 0"]);
    expect(r.host.querySelector("ol li")!.getAttribute("aria-label")).toBe("1. Mobile, 70 points on average, you gave 70");
  });
});

describe("points on the join page", () => {
  it("answers, sends, shows sent and results, can change", () => {
    const j = mountJoin({ activity: { def: def() as never } });
    cleanup.push(j.unmount);
    expect(j.h1()).toBe("Where?");
    const send = () => byText(j.host, "Send") as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    for (let i = 0; i < 10; i++) click(j.host.querySelector('button[aria-label="Add 10 points to Speed"]'));
    expect(send().disabled).toBe(false);
    click(send());
    expect(j.host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(j.h1()).toBe("Sent");
    const mine = j.engage.myResponses(j.activityId, (j.client as unknown as { key: string }).key);
    expect(mine[0]!.env.data).toEqual({ points: { a: 100 } });
    expect(j.host.textContent).toContain("You: 100");
    click(byText(j.host, "Change answer"));
    expect(j.host.querySelector(".ob-points-budget-text")!.textContent).toBe("All 100 points placed");
  });

  it("points left: asks 'Send anyway?' before sending", () => {
    const j = mountJoin({ activity: { def: def() as never } });
    cleanup.push(j.unmount);
    const key = (j.client as unknown as { key: string }).key;
    const send = () => byText(j.host, "Send") as HTMLButtonElement;
    const dialog = () => j.host.querySelector('[role="alertdialog"]');
    click(j.host.querySelector('button[aria-label="Add 10 points to Speed"]'));
    click(send());
    expect(dialog()).not.toBeNull();
    const q = document.getElementById(dialog()!.getAttribute("aria-labelledby")!);
    expect(q!.textContent).toBe("90 points are left. Send anyway?");
    expect(document.activeElement).toBe(byText(j.host, "Send anyway"));
    expect(j.engage.myResponses(j.activityId, key)).toHaveLength(0);

    // Keep editing: nothing sent, focus back on Send.
    click(byText(j.host, "Keep editing"));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(send());
    expect(j.engage.myResponses(j.activityId, key)).toHaveLength(0);

    // Escape cancels too.
    click(send());
    act(() => {
      dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();

    // Editing the split closes the question.
    click(send());
    click(j.host.querySelector('button[aria-label="Add 10 points to Mobile"]'));
    expect(dialog()).toBeNull();

    click(send());
    click(byText(j.host, "Send anyway"));
    expect(j.h1()).toBe("Sent");
    expect(j.engage.myResponses(j.activityId, key)[0]!.env.data).toEqual({ points: { a: 10, b: 10 } });
  });

  it("must use all: no question once the budget is placed", () => {
    const j = mountJoin({ activity: { def: def({ mustSpendAll: true }) as never } });
    cleanup.push(j.unmount);
    for (let i = 0; i < 10; i++) click(j.host.querySelector('button[aria-label="Add 10 points to Speed"]'));
    click(byText(j.host, "Send"));
    expect(j.host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(j.h1()).toBe("Sent");
  });
});
