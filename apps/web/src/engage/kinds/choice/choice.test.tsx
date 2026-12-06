import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classic, THEMES, type ShapeOf } from "@open-board/schema";
import { ChoiceDef, RESPONSES_MAP, type ActivitySnapshot, type ChoiceResults, type ResponseEnvelope } from "@open-board/schema/engage";
import { mountJoin } from "../../../join/testing";
import { byText, click, render, type } from "../../../test/render";
import { joinKinds } from "../join";
import { canvasKinds } from "../canvas";
import { editorKinds } from "../editor";
import { ChoiceBars } from "./ChoiceBars";
import { choiceCard, choiceLayout } from "./card";
import { CHOICE_EDITOR_COPY, ChoiceEditor } from "./Editor";
import { choiceHint } from "./Participant";

vi.mock("../../../app/engine/effects", async (orig) => {
  const m = await orig<typeof import("../../../app/engine/effects")>();
  return { ...m, fillSurface: (ctx: CanvasRenderingContext2D, _p: Path2D, _b: unknown, fill: string) => ((ctx.fillStyle = fill), ctx.fill()) };
});
import { activitySvg, drawActivity, NO_ENGAGE } from "../../../app/engine/activityCard";
import { ACCENT, setActiveTheme } from "../../../app/engine/theme";

const opts = (...t: string[]) => t.map((text) => ({ text }));
const def = (over: Partial<ChoiceDef> = {}): ChoiceDef =>
  ChoiceDef.parse({ kind: "choice", title: "Lunch?", options: opts("Pizza", "Salad", "Tacos"), ...over });

describe("registries", () => {
  it("choice is in the join, canvas and editor registries", () => {
    expect(joinKinds.get("choice")).toBeDefined();
    expect(canvasKinds.get("choice")).toBe(choiceCard);
    expect(editorKinds.get("choice")).toBeDefined();
  });
  it("choice.css uses theme tokens only", () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "choice.css"), "utf8");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).toMatch(/\.ob-choice-fill[^}]*var\(--ob-accent\)/);
  });
});

describe("join page", () => {
  let mounted: Array<{ unmount(): void }> = [];
  const mount = (d: ChoiceDef, name?: string) => {
    const j = mountJoin({ activity: { def: d as never }, name });
    mounted.push(j);
    return j;
  };
  const inputs = (h: HTMLElement) => [...h.querySelectorAll<HTMLInputElement>(".ob-choice input")];
  const responses = (j: ReturnType<typeof mountJoin>) => [...j.doc.getMap(RESPONSES_MAP).values()] as ResponseEnvelope[];
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    mounted.forEach((m) => m.unmount());
    mounted = [];
    vi.useRealTimers();
  });

  it("single choice: radios, legend, hint, Send writes once", () => {
    const j = mount(def());
    const ins = inputs(j.host);
    expect(ins.map((i) => i.type)).toEqual(["radio", "radio", "radio"]);
    expect(j.host.querySelector("legend")!.textContent).toBe("Lunch?");
    expect(j.text()).toContain("Pick one");
    expect((byText(j.host, "Send") as HTMLButtonElement).disabled).toBe(true);
    click(ins[1]);
    click(byText(j.host, "Send"));
    expect(responses(j).map((r) => r.data)).toEqual([{ picks: [1] }]);
    expect(j.h1()).toBe("Sent");
  });

  it("several picks: checkboxes, counter, limit message, no write over the limit", () => {
    const j = mount(def({ maxVotes: 2 }));
    expect(j.text()).toContain("Pick up to 2");
    const ins = inputs(j.host);
    expect(ins[0]!.type).toBe("checkbox");
    click(ins[0]);
    click(ins[2]);
    expect(j.text()).toContain("2 of 2 picked");
    click(ins[1]);
    expect(ins[1]!.checked).toBe(false);
    expect(ins[1]!.getAttribute("aria-disabled")).toBe("true");
    expect(j.text()).toContain("You can pick up to 2. Unpick one first.");
    click(byText(j.host, "Send"));
    expect(responses(j)[0]!.data).toEqual({ picks: [0, 2] });
  });

  it("pick any when the limit covers every option", () => {
    expect(choiceHint(def({ maxVotes: 5 }))).toBe("Pick any that apply");
  });

  it("sent screen shows results; Change answer refills the picks", () => {
    const j = mount(def());
    click(inputs(j.host)[2]);
    click(byText(j.host, "Send"));
    act(() => void vi.advanceTimersByTime(2000));
    expect(j.host.querySelector(".ob-choice-bars")).not.toBeNull();
    expect([...j.host.querySelectorAll(".ob-choice-bars .ob-choice-sr")].map((e) => e.textContent)).toContain("Tacos (you): 1 answer, 100%");
    click(byText(j.host, "Change answer"));
    expect(inputs(j.host)[2]!.checked).toBe(true);
  });

  it("option text renders as text", () => {
    const j = mount(def({ options: opts("<b>bold</b>", "b") }));
    expect(j.host.querySelector(".ob-choice b")).toBeNull();
    expect(j.text()).toContain("<b>bold</b>");
  });
});

describe("ChoiceBars", () => {
  it("counts vs percent, labels, (you), zero respondents", () => {
    const r = render(<ChoiceBars options={["Pizza", "Salad"]} counts={[12, 0]} respondents={30} showAs="count" mine={[0]} />);
    const items = [...r.host.querySelectorAll("li")];
    expect(items[0]!.querySelector(".ob-choice-sr")!.textContent).toBe("Pizza (you): 12 answers, 40%");
    expect(items[0]!.querySelector(".ob-choice-bar-head")!.getAttribute("aria-hidden")).toBe("true");
    expect(items[0]!.textContent).toContain("12");
    expect(items[0]!.textContent).toContain("(you)");
    expect(r.host.querySelector(".ob-choice-track")!.getAttribute("aria-hidden")).toBe("true");
    r.rerender(<ChoiceBars options={["Pizza", "Salad"]} counts={[0, 0]} respondents={0} showAs="percent" />);
    expect(r.host.textContent).toContain("0%");
    expect(r.host.innerHTML).not.toContain("NaN");
    r.unmount();
  });
});

describe("editor", () => {
  const mountEditor = (d: ChoiceDef, locked = false) => {
    const onChange = vi.fn();
    const r = render(<ChoiceEditor def={d} onChange={onChange} locked={locked} />);
    return { r, onChange, rows: () => [...r.host.querySelectorAll<HTMLInputElement>('input[aria-label^="Option"]')] };
  };
  it("adds up to 12 options, then the Add button is gone", () => {
    let cur = def();
    const onChange = vi.fn((d: ChoiceDef) => (cur = d));
    const r = render(<ChoiceEditor def={cur} onChange={onChange} />);
    for (let i = 3; i < 12; i++) {
      click(byText(r.host, "+ Add option"));
      type(r.host.querySelectorAll<HTMLInputElement>('input[aria-label^="Option"]')[i], `o${i}`);
      r.rerender(<ChoiceEditor def={cur} onChange={onChange} />);
    }
    expect(cur.options).toHaveLength(12);
    expect(byText(r.host, "+ Add option")).toBeNull();
    r.unmount();
  });
  it("empty rows are not saved; fewer than 2 shows a hint", () => {
    const e = mountEditor(def({ options: opts("a", "b") }));
    type(e.rows()[1], "  ");
    expect(e.onChange).not.toHaveBeenCalled();
    expect(e.r.host.textContent).toContain(CHOICE_EDITOR_COPY.tooFew);
    const msg = e.r.host.querySelector('[role="alert"]')!;
    expect(e.rows()[1]!.getAttribute("aria-describedby")).toBe(msg.id);
    expect(e.rows()[1]!.getAttribute("aria-invalid")).toBe("true");
    expect(e.rows()[0]!.getAttribute("aria-invalid")).toBeNull();
    type(e.rows()[1], "c");
    expect(e.r.host.querySelector('[role="alert"]')).toBeNull();
    expect(e.rows()[1]!.getAttribute("aria-describedby")).toBeNull();
    e.r.unmount();
  });
  it("duplicate warning", () => {
    const e = mountEditor(def({ options: opts("Pizza", "pizza") }));
    expect(e.r.host.textContent).toContain("Two options are the same.");
    e.r.unmount();
  });
  it("several answers: limit follows option count; donut disabled", () => {
    const e = mountEditor(def({ maxVotes: 3, chart: "bars" }));
    const max = e.r.host.querySelector<HTMLInputElement>(".ob-choice-max")!;
    expect(max.max).toBe("3");
    expect((byText(e.r.host, "Donut") as HTMLButtonElement).disabled).toBe(true);
    click(e.r.host.querySelector('[aria-label="Remove option 3"]'));
    expect(e.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxVotes: 2, options: opts("Pizza", "Salad") }));
    e.r.unmount();
  });
  it("locked: text edits save; structural controls are disabled", () => {
    const e = mountEditor(def(), true);
    type(e.rows()[1], "Soup");
    expect(e.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ options: opts("Pizza", "Soup", "Tacos") }));
    expect((byText(e.r.host, "+ Add option") as HTMLButtonElement).disabled).toBe(true);
    expect((e.r.host.querySelector('[aria-label="Remove option 1"]') as HTMLButtonElement).disabled).toBe(true);
    expect((e.r.host.querySelector('[aria-label="Move option 2 up"]') as HTMLButtonElement).disabled).toBe(true);
    e.onChange.mockClear();
    type(e.rows()[1], "");
    expect(e.onChange).not.toHaveBeenCalled();
    expect(e.r.host.textContent).toContain(CHOICE_EDITOR_COPY.lockedCount(3));
    e.r.unmount();
  });
  it("reorder moves the option", () => {
    const e = mountEditor(def());
    click(e.r.host.querySelector('[aria-label="Move option 2 up"]'));
    expect(e.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ options: opts("Salad", "Pizza", "Tacos") }));
    e.r.unmount();
  });
});

describe("card", () => {
  afterEach(() => setActiveTheme(classic));
  const results = (counts: number[], respondents = 3): ChoiceResults => ({
    respondents, votes: counts.reduce((a, b) => a + b, 0), counts, percents: counts.map((c) => Math.round((100 * c) / Math.max(1, respondents))),
  });
  const box = { x: 0, y: 0, w: 440, h: 240 };

  it("layout: 2, 6, 12 options; +N more when small; zero bars without answers", () => {
    for (const n of [2, 6, 12]) {
      const d = def({ options: Array.from({ length: n }, (_, i) => ({ text: `o${i}` })) });
      const l = choiceLayout(d, null, box);
      expect(l.rows.length + (l.more ? Number(l.more.match(/\d+/)![0]) : 0)).toBe(n);
      expect(l.rows.every((r) => r.share === 0 && r.value === "")).toBe(true);
    }
    const small = choiceLayout(def({ options: Array.from({ length: 12 }, (_, i) => ({ text: `o${i}` })) }), null, { x: 0, y: 0, w: 220, h: 80 });
    expect(small.more).toMatch(/^\+\d+ more$/);
  });
  it("values follow showAs; bar share is relative to the top option", () => {
    expect(choiceLayout(def(), results([2, 1, 0]), box).rows.map((r) => [r.value, r.share])).toEqual([["2", 1], ["1", 0.5], ["0", 0]]);
    expect(choiceLayout(def({ showAs: "percent" }), results([2, 1, 0]), box).rows.map((r) => r.value)).toEqual(["67%", "33%", "0%"]);
  });
  it("donut only for single choice on a wide card", () => {
    expect(choiceLayout(def({ chart: "donut" }), results([2, 1, 0]), box).mode).toBe("donut");
    expect(choiceLayout(def({ chart: "donut" }), results([2, 1, 0]), { ...box, w: 300 }).mode).toBe("bars");
    expect(choiceLayout(def({ chart: "donut", maxVotes: 2 }), results([2, 1, 0]), box).mode).toBe("bars");
  });

  function stubCtx() {
    const texts: string[] = [];
    const fills: unknown[] = [];
    const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "" };
    const stack: Array<Record<string, unknown>> = [];
    const methods: Record<string, (...a: unknown[]) => unknown> = {
      save: () => stack.push({ ...state }),
      restore: () => Object.assign(state, stack.pop()),
      fillText: (t) => texts.push(String(t)),
      fillRect: () => fills.push(state.fillStyle),
      stroke: () => fills.push(state.strokeStyle),
      fill: () => fills.push(state.fillStyle),
      getTransform: () => ({ a: 1, b: 0 }),
      measureText: () => ({ width: 10 }),
    };
    const ctx = new Proxy(state, {
      get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
      set: (t, k: string, v) => ((t[k] = v), true),
    });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, fills };
  }
  const shape = (d: ChoiceDef, snap: ActivitySnapshot | null): ShapeOf<"activity"> =>
    ({
      id: "shape:choice01", typeName: "shape", type: "activity", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0,
      opacity: 1, isLocked: false, meta: {}, props: { w: 480, h: 360, def: d }, results: snap,
    }) as ShapeOf<"activity">;
  const snap = (over: Partial<ActivitySnapshot> = {}): ActivitySnapshot => ({
    session: "sess1", rev: 0, state: "open", hidden: false, respondents: 3, data: results([2, 1, 0]), ...over,
  });
  const live = { ...NO_ENGAGE, liveSessionId: "sess1" };

  it("draws each state without throwing; live values; hidden draws no values", () => {
    for (const [s, ctx] of [[null, NO_ENGAGE], [snap(), live], [snap({ hidden: true }), live], [snap({ state: "closed" }), NO_ENGAGE]] as const) {
      const c = stubCtx();
      expect(() => drawActivity(c.ctx, shape(def(), s), { zoom: 1, engage: ctx })).not.toThrow();
      if (s && !s.hidden) expect(c.texts).toEqual(expect.arrayContaining(["Pizza", "2", "Salad", "1"]));
      if (s?.hidden) expect(c.texts).not.toContain("Pizza");
      if (!s) expect(c.texts).toContain("Not started");
    }
  });
  it("uses the active theme's accent for bars", () => {
    for (const t of Object.values(THEMES)) {
      setActiveTheme(t);
      const c = stubCtx();
      drawActivity(c.ctx, shape(def(), snap()), { zoom: 1, engage: live });
      expect(c.fills).toContain(ACCENT);
    }
  });
  it("SVG export escapes option text and draws the donut", () => {
    const svg = activitySvg(shape(def({ options: opts("<b>&", "b"), chart: "donut" }), snap({ data: results([1, 1]) })), live);
    expect(svg).toContain("&lt;b&gt;&amp;");
    expect(svg).not.toContain("<b>");
    expect(svg).toMatch(/<path d="M/);
  });
});
