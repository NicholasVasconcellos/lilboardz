import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { closeActivity, publishedFor, stampActivity, type StoredDef } from "@open-board/schema/engage";
import * as Y from "yjs";
import { createShapeId } from "@open-board/schema";
import { EngageDoc } from "@open-board/schema/engage";
import { click } from "../../../test/render";
import { mountJoin } from "../../../join/testing";

const def: StoredDef = {
  kind: "quiz", title: "Largest planet?", options: [{ text: "Mars" }, { text: "Jupiter" }, { text: "<b>Venus</b>" }],
  correct: [1], timeLimitSec: 20, speedBonus: true, reveal: "manual", anonymous: false, hideResults: false, presenterCanAnswer: false,
};
const pub = (d: StoredDef = def) => publishedFor(d, false);

let unmount: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => {
  unmount.forEach((f) => f());
  unmount = [];
  vi.useRealTimers();
});

function mount(opts: { name?: string; d?: StoredDef } = {}) {
  const j = mountJoin({ activity: { def: pub(opts.d) }, name: opts.name === undefined ? "Ana" : opts.name });
  unmount.push(j.unmount);
  const options = () => [...j.host.querySelectorAll<HTMLButtonElement>(".ob-quiz-option")];
  const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const stamp = () => j.act(() => void stampActivity(j.engage, j.activityId, opts.d ?? def));
  const close = () => j.act(() => closeActivity(j.engage, j.activityId, opts.d ?? def));
  const reveal = () => j.act(() => j.engage.setRevealed(j.activityId, true, opts.d ?? def));
  return { ...j, options, tick, stamp, close, reveal };
}

describe("quiz join screens", () => {
  it("asks for a nickname first", () => {
    const j = mount({ name: "" });
    expect(j.text()).toMatch(/name/i);
    expect(j.options()).toHaveLength(0);
  });

  it("renders the question, options as text and a countdown; no correct marks", () => {
    const j = mount();
    expect(j.h1()).toBe("Largest planet?");
    expect(j.options().map((b) => b.textContent)).toEqual(["AA: Mars", "BB: Jupiter", "CC: <b>Venus</b>"]);
    expect(j.host.querySelector(".ob-quiz-option b")).toBeNull();
    expect(j.host.querySelector('[role="timer"]')!.textContent).toBe("20 s");
    expect(j.text()).not.toContain("✓");
    expect(j.text()).not.toContain("(correct)");
  });

  it("one tap writes one answer with the elapsed time; buttons lock", () => {
    const j = mount();
    j.tick(3000);
    click(j.options()[1]!);
    const mine = j.engage.myResponses(j.activityId, j.client.key);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.env).toMatchObject({ name: "Ana", data: { option: 1, elapsedMs: 3000 } });
    expect(j.options().every((b) => b.disabled)).toBe(true);
    expect(j.options()[1]!.getAttribute("aria-pressed")).toBe("true");
    click(j.options()[0]!);
    expect(j.engage.myResponses(j.activityId, j.client.key)).toHaveLength(1);
    expect(j.text()).toContain("Answer locked.");
    expect(j.text()).toContain("Sending...");
    j.stamp();
    j.tick(300); // the screen polls for its stamp while it waits
    expect(j.text()).toContain("Waiting for the others.");
  });

  it("time running out disables the buttons before any close arrives", () => {
    const j = mount();
    j.tick(10_000);
    expect(j.host.querySelector(".ob-quiz-sr[aria-live]")!.textContent).toBe("10 seconds left");
    j.tick(10_100);
    expect(j.options().every((b) => b.disabled)).toBe(true);
    expect(j.text()).toContain("Time's up. No answer this round.");
  });

  it("locked, then reveal: correct with points, total and rank", () => {
    const j = mount();
    j.tick(2000);
    click(j.options()[1]!);
    j.stamp();
    j.close();
    expect(j.text()).toContain("Answers are locked. Waiting for the host to reveal.");
    j.reveal();
    j.tick(1100);
    expect(j.text()).toMatch(/Correct! \+950 points/);
    expect(j.text()).toContain("Total: 950 points, rank 1 of 1");
    expect(j.text()).toContain("(correct)");
  });

  it("wrong, no answer and late answers", () => {
    const wrong = mount();
    click(wrong.options()[0]!);
    wrong.stamp();
    wrong.close();
    wrong.reveal();
    expect(wrong.text()).toContain("Not quite. Correct answer: Jupiter");

    const none = mount();
    none.close();
    none.reveal();
    expect(none.text()).toContain("No answer. Correct answer: Jupiter");

    const late = mount();
    click(late.options()[1]!);
    late.close(); // the host closes: the sweep stamps it... unless it came too late
    late.act(() => late.engage.responses.delete(`${late.activityId}|stamp|${late.client.key}`));
    late.reveal();
    expect(late.text()).toContain("Your answer arrived after time ran out.");
  });

  it("bars are hidden when results are hidden", () => {
    const j = mount();
    click(j.options()[1]!);
    j.stamp();
    j.close();
    j.tick(1100);
    expect(j.host.querySelector(".ob-choice-bars")).not.toBeNull();
    j.act(() => j.engage.setHidden(j.activityId, true));
    expect(j.host.querySelector(".ob-choice-bars")).toBeNull();
  });

  it("joining mid-question shows the time left; a reload continues the countdown", () => {
    const j = mount();
    j.tick(5000);
    j.reload();
    expect(j.host.querySelector('[role="timer"]')!.textContent).toBe("15 s");
  });

  it("offline tap shows the offline line", () => {
    const j = mount();
    const on = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    j.act(() => window.dispatchEvent(new Event("offline")));
    click(j.options()[1]!);
    expect(j.text()).toContain("No connection. Your answer will send when you're back online.");
    on.mockRestore();
  });
});

describe("late join", () => {
  it("joining mid-question counts down from the host's open time", () => {
    const doc = new Y.Doc();
    const e = new EngageDoc(doc, "host");
    e.startSession("s1", "Quiz night", { key: "h", name: "Host", color: "#112233" });
    const id = createShapeId();
    e.open(id, pub(), Date.now() - 8000);
    const j = mountJoin({ doc, name: "Ana" });
    unmount.push(j.unmount);
    expect(j.host.querySelector('[role="timer"]')!.textContent).toBe("12 s");
  });
});

const LB: StoredDef = { kind: "leaderboard", title: "Leaderboard", anonymous: false, hideResults: false, presenterCanAnswer: false };

describe("leaderboard join screen", () => {
  it("no scores yet", () => {
    const j = mountJoin({ activity: { def: LB }, name: "Ana" });
    unmount.push(j.unmount);
    expect(j.h1()).toBe("Leaderboard");
    expect(j.text()).toContain("No scores yet.");
  });

  it("top 10 of 12, own rank 12 pinned; own row marked", () => {
    const j = mount();
    for (let i = 0; i < 11; i++) {
      j.act(() => j.engage.respond(j.activityId, `p${String(i).padStart(2, "0")}`, { option: 1, elapsedMs: 1000 + i * 100 }, { name: `P${i}` }));
    }
    click(j.options()[0]!); // wrong
    j.stamp();
    j.close();
    j.reveal();
    const lb = createShapeId();
    j.act(() => void j.engage.open(lb, LB));
    j.tick(1100);
    const rows = [...j.host.querySelectorAll(".ob-lb-row")];
    expect(rows).toHaveLength(11);
    expect(rows[0]!.textContent).toMatch(/^1\.P0/);
    expect(rows[10]!.textContent).toBe("12.Ana (You)0");
    expect(rows[10]!.getAttribute("aria-current")).toBe("true");
    expect(j.host.querySelector("ol.ob-lb-list")).not.toBeNull();
  });
});
