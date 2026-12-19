import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RankingDef, RESPONSES_MAP, shuffledItems, type RankingResponse } from "@open-board/schema/engage";
import { byText, click, render } from "../../../test/render";
import { mountJoin } from "../../../join/testing";
import { RankingParticipant, RANK_COPY } from "./Participant";
import { RankingResultsList } from "./Results";
import { aggregateRanking } from "@open-board/schema/engage";

const mkDef = (over: Partial<RankingDef> = {}): RankingDef =>
  RankingDef.parse({
    kind: "ranking", title: "Rank", allowPartial: false, shuffle: false,
    items: [{ id: "A", text: "Budget" }, { id: "B", text: "Team size" }, { id: "C", text: "Scope" }],
    ...over,
  });

let mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  sessionStorage.clear();
});

function mount(def: RankingDef, opts: { value?: RankingResponse | null; seed?: string; disabled?: boolean } = {}) {
  const onChange = vi.fn();
  const props = (d: RankingDef) => ({ def: d, value: opts.value ?? null, onChange, disabled: !!opts.disabled, seed: opts.seed });
  const r = render(<RankingParticipant {...props(def)} />);
  mounted.push(r);
  const q = (sel: string) => r.host.querySelector<HTMLElement>(sel);
  return {
    ...r,
    onChange,
    last: () => onChange.mock.calls.at(-1)?.[0] as RankingResponse | null,
    rerenderDef: (d: RankingDef) => r.rerender(<RankingParticipant {...props(d)} />),
    pool: () => [...r.host.querySelectorAll('[aria-label="Not ranked yet"] button')].map((b) => b.textContent),
    // Rows have no aria-label (it would hide their buttons from some screen readers): read the visible number and text.
    ranked: () => [...r.host.querySelectorAll("[data-rank-id]")].map((li) => `${li.querySelector(".ob-rank-num")!.textContent}. ${li.querySelector(".ob-rank-text")!.textContent}`),
    btn: (label: string) => q(`[aria-label="${label}"]`),
    live: () => q('[aria-live="polite"]')!.textContent,
    tap: (text: string) => click(byText(r.host, text)),
  };
}

describe("RankingParticipant", () => {
  it("renders helper, placeholder and one pool button per item", () => {
    const m = mount(mkDef());
    expect(m.host.textContent).toContain(RANK_COPY.helper);
    expect(m.host.textContent).toContain(RANK_COPY.placeholder);
    expect(m.pool()).toEqual(["Budget", "Team size", "Scope"]);
    expect(m.host.querySelector('ol[aria-label="Your ranking"]')).not.toBeNull();
  });

  it("shuffle on: pool follows shuffledItems for the seed", () => {
    const def = mkDef({ shuffle: true, items: "0123456789".split("").map((id) => ({ id, text: `T${id}` })) });
    const m = mount(def, { seed: "k|a|0" });
    expect(m.pool()).toEqual(shuffledItems(def, "k|a|0").map((i) => i.text));
  });

  it("tapping builds the order; partial off reports null until all are ranked", () => {
    const m = mount(mkDef());
    expect(m.host.textContent).toContain(RANK_COPY.rankAll(3));
    m.tap("Team size");
    m.tap("Budget");
    expect(m.ranked()).toEqual(["1. Team size", "2. Budget"]);
    for (const li of m.host.querySelectorAll("[data-rank-id]")) expect(li.hasAttribute("aria-label")).toBe(false);
    expect(m.last()).toBeNull();
    expect(m.live()).toBe("Budget added at position 2 of 3");
    m.tap("Scope");
    expect(m.last()).toEqual({ order: ["B", "A", "C"] });
    expect(m.host.textContent).not.toContain(RANK_COPY.rankAll(3));
  });

  it("partial on: one item is enough; none shows the hint", () => {
    const m = mount(mkDef({ allowPartial: true }));
    expect(m.host.textContent).toContain(RANK_COPY.rankOne);
    m.tap("Scope");
    expect(m.last()).toEqual({ order: ["C"] });
  });

  it("up/down buttons move rows; edges do nothing; focus stays on the moved button", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
    click(m.btn("Move Budget up"));
    expect(m.ranked()[0]).toBe("1. Budget");
    expect(m.btn("Move Budget up")!.getAttribute("aria-disabled")).toBe("true");
    click(m.btn("Move Budget down"));
    expect(m.ranked()).toEqual(["1. Team size", "2. Budget", "3. Scope"]);
    expect(document.activeElement).toBe(m.btn("Move Budget down"));
    expect(m.live()).toBe("Budget moved to position 2 of 3");
    click(m.btn("Move Scope down"));
    expect(m.ranked()[2]).toBe("3. Scope");
    expect(m.last()).toEqual({ order: ["B", "A", "C"] });
  });

  it("keyboard on the handle: pick up, move, drop; Escape restores; Home/End", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
    const key = (label: string, k: string) =>
      act(() => {
        m.btn(label)!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
      });
    key("Reorder Budget", " ");
    expect(m.btn("Reorder Budget")!.getAttribute("aria-pressed")).toBe("true");
    expect(m.live()).toBe(RANK_COPY.picked("Budget"));
    key("Reorder Budget", "ArrowDown");
    expect(m.ranked()[1]).toBe("2. Budget");
    key("Reorder Budget", " ");
    expect(m.live()).toBe(RANK_COPY.dropped(2));
    key("Reorder Budget", "Enter");
    key("Reorder Budget", "End");
    expect(m.ranked()[2]).toBe("3. Budget");
    key("Reorder Budget", "Escape");
    expect(m.ranked()[1]).toBe("2. Budget");
    expect(m.live()).toBe(RANK_COPY.cancelled);
    key("Reorder Scope", "Enter");
    key("Reorder Scope", "Home");
    expect(m.ranked()[0]).toBe("1. Scope");
  });

  it("x returns the item to the pool and focuses it", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
    click(m.btn("Remove Team size from your ranking"));
    expect(m.pool()).toEqual(["Team size"]);
    expect(document.activeElement?.textContent).toBe("Team size");
    expect(m.live()).toBe("Team size removed");
    expect(m.last()).toBeNull();
  });

  it("draft is kept in sessionStorage; a corrupt or mismatched draft is ignored", () => {
    const m = mount(mkDef(), { seed: "s1" });
    m.tap("Scope");
    m.unmount();
    mounted = [];
    expect(mount(mkDef(), { seed: "s1" }).ranked()).toEqual(["1. Scope"]);
    sessionStorage.setItem("lb-engage-rank:s2", "{bad");
    expect(mount(mkDef(), { seed: "s2" }).ranked()).toEqual([]);
    sessionStorage.setItem("lb-engage-rank:s3", JSON.stringify(["A", "Z"]));
    expect(mount(mkDef(), { seed: "s3" }).ranked()).toEqual([]);
  });

  it("def change: removed item leaves, new item goes to the pool, renamed updates, notice shown", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
    m.rerenderDef(mkDef({ items: [{ id: "A", text: "Money" }, { id: "C", text: "Scope" }, { id: "D", text: "Tools" }] }));
    expect(m.ranked()).toEqual(["1. Money", "2. Scope"]);
    expect(m.pool()).toEqual(["Tools"]);
    expect(m.host.textContent).toContain(RANK_COPY.changed);
    expect(m.last()).toBeNull();
  });

  it("disabled: nothing changes", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B"] }, disabled: true });
    click(m.btn("Move Team size up"));
    click(m.btn("Remove Budget from your ranking"));
    expect(m.ranked()).toEqual(["1. Budget", "2. Team size"]);
  });

  it("markup in item text renders as text", () => {
    const m = mount(mkDef({ items: [{ id: "A", text: "<img src=x onerror=alert(1)>" }, { id: "B", text: "b" }] }));
    expect(m.host.querySelector("img")).toBeNull();
    expect(m.pool()[0]).toBe("<img src=x onerror=alert(1)>");
  });

  it("pointer drag on the handle reorders; pointercancel restores", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
    const rows = [...m.host.querySelectorAll<HTMLElement>("[data-rank-id]")];
    rows.forEach((el, i) => (el.getBoundingClientRect = () => ({ top: i * 50, height: 50, bottom: i * 50 + 50, left: 0, right: 100, width: 100, x: 0, y: i * 50, toJSON() {} }) as DOMRect));
    const handle = m.btn("Reorder Budget")!;
    const ev = (type: string, y: number) => {
      const e = new MouseEvent(type, { bubbles: true, clientY: y, button: 0 }) as MouseEvent & { pointerId: number };
      Object.defineProperty(e, "pointerId", { value: 1 });
      act(() => {
        handle.dispatchEvent(e);
      });
    };
    ev("pointerdown", 25);
    ev("pointermove", 90);
    expect(m.ranked()).toEqual(["1. Team size", "2. Budget", "3. Scope"]);
    ev("pointerup", 90);
    expect(m.last()).toEqual({ order: ["B", "A", "C"] });
    const h2 = m.btn("Reorder Budget")!;
    const ev2 = (type: string, y: number) => {
      const e = new MouseEvent(type, { bubbles: true, clientY: y, button: 0 });
      Object.defineProperty(e, "pointerId", { value: 2 });
      act(() => {
        h2.dispatchEvent(e);
      });
    };
    ev2("pointerdown", 75);
    ev2("pointermove", 140);
    ev2("pointercancel", 140);
    expect(m.ranked()).toEqual(["1. Team size", "2. Budget", "3. Scope"]);
  });

  it("def change mid-drag cancels the drag; the drop never restores a removed item", () => {
    const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
    const rows = [...m.host.querySelectorAll<HTMLElement>("[data-rank-id]")];
    rows.forEach((el, i) => (el.getBoundingClientRect = () => ({ top: i * 50, height: 50, bottom: i * 50 + 50, left: 0, right: 100, width: 100, x: 0, y: i * 50, toJSON() {} }) as DOMRect));
    const handle = m.btn("Reorder Budget")!;
    const ev = (type: string, y: number) => {
      const e = new MouseEvent(type, { bubbles: true, clientY: y, button: 0 });
      Object.defineProperty(e, "pointerId", { value: 3 });
      act(() => {
        handle.dispatchEvent(e);
      });
    };
    ev("pointerdown", 25);
    ev("pointermove", 90);
    m.rerenderDef(mkDef({ items: [{ id: "A", text: "Budget" }, { id: "C", text: "Scope" }] }));
    expect(m.ranked()).toEqual(["1. Budget", "2. Scope"]);
    ev("pointerup", 90);
    expect(m.ranked()).toEqual(["1. Budget", "2. Scope"]);
    expect(m.last()).toEqual({ order: ["A", "C"] });
  });

  describe("touch long-press", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const touch = (el: Element, type: string, y: number, x = 10) => {
      const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { touches: Array<{ clientX: number; clientY: number }> };
      Object.defineProperty(e, "touches", { value: type === "touchend" ? [] : [{ clientX: x, clientY: y }] });
      act(() => {
        el.dispatchEvent(e);
      });
      return e;
    };
    const setup = () => {
      const m = mount(mkDef(), { value: { order: ["A", "B", "C"] } });
      const rows = [...m.host.querySelectorAll<HTMLElement>("[data-rank-id]")];
      rows.forEach((el, i) => (el.getBoundingClientRect = () => ({ top: i * 50, height: 50 }) as DOMRect));
      return { m, text: rows[0]!.querySelector(".ob-rank-text")! };
    };
    it("no drag before 300 ms; after it touchmove is prevented and reorders", () => {
      const { m, text } = setup();
      touch(text, "touchstart", 25);
      expect(touch(text, "touchmove", 26).defaultPrevented).toBe(false);
      act(() => void vi.advanceTimersByTime(300));
      const mv = touch(text, "touchmove", 90);
      expect(mv.defaultPrevented).toBe(true);
      touch(text, "touchend", 90);
      expect(m.last()).toEqual({ order: ["B", "A", "C"] });
    });
    it("moving more than 8 px first cancels the long-press; touchcancel restores", () => {
      const { m, text } = setup();
      touch(text, "touchstart", 25);
      touch(text, "touchmove", 40);
      act(() => void vi.advanceTimersByTime(400));
      expect(touch(text, "touchmove", 90).defaultPrevented).toBe(false);
      expect(m.ranked()[0]).toBe("1. Budget");
      touch(text, "touchend", 90);
      touch(text, "touchstart", 25);
      act(() => void vi.advanceTimersByTime(300));
      touch(text, "touchmove", 140);
      touch(text, "touchcancel", 140);
      expect(m.ranked()).toEqual(["1. Budget", "2. Team size", "3. Scope"]);
    });
  });
});

describe("RankingResultsList", () => {
  const def = mkDef();
  const res = (orders: string[][]) => aggregateRanking(def, orders.map((o, i) => ({ key: `k${i}`, env: { rev: 0, at: 0, data: { order: o } } })));
  it("consensus order with avg, ties and the answered count", () => {
    const r = render(<RankingResultsList def={def} results={res([["A", "B", "C"], ["B", "A", "C"], ["B"]])} />);
    mounted.push(r);
    const rows = [...r.host.querySelectorAll("li")].map((li) => li.querySelector(".ob-rank-sr")?.textContent);
    expect(rows).toEqual(["1. Team size, average position 1.3", "2. Budget, average position 1.8", "3. Scope, average position 2.8"]);
    expect(r.host.textContent).toContain("avg 1.3");
    expect(r.host.textContent).toContain("3 answered");
    const tie = render(<RankingResultsList def={def} results={res([["A", "B", "C"], ["A", "C", "B"]])} />);
    mounted.push(tie);
    expect([...tie.host.querySelectorAll(".ob-rank-badge")].map((b) => b.textContent)).toEqual(["1", "2=", "2="]);
    expect(tie.host.querySelectorAll("li")[1]!.querySelector(".ob-rank-sr")?.textContent).toContain(", tied");
  });
  it("no voters: definition order and no numbers", () => {
    const r = render(<RankingResultsList def={def} results={res([])} />);
    mounted.push(r);
    expect(r.host.textContent).not.toContain("avg");
    expect([...r.host.querySelectorAll(".ob-rank-text")].map((x) => x.textContent)).toEqual(["Budget", "Team size", "Scope"]);
  });
  it("rows glide to their new place (FLIP)", () => {
    let top = 0;
    const gbr = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: (top += 40) }) as DOMRect);
    const r = render(<RankingResultsList def={def} results={res([["A", "B", "C"]])} />);
    mounted.push(r);
    r.rerender(<RankingResultsList def={def} results={res([["C", "B", "A"]])} />);
    expect([...r.host.querySelectorAll<HTMLElement>("li")].some((li) => li.style.transition.includes("300ms"))).toBe(true);
    gbr.mockRestore();
  });
  it("reduced motion: no transform on reorder", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    let top = 0;
    const gbr = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: (top += 40) }) as DOMRect);
    const r = render(<RankingResultsList def={def} results={res([["A", "B", "C"]])} />);
    mounted.push(r);
    r.rerender(<RankingResultsList def={def} results={res([["C", "B", "A"]])} />);
    for (const li of r.host.querySelectorAll<HTMLElement>("li")) expect(li.style.transform).toBe("");
    gbr.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe("ranking on the join page", () => {
  it("rank, send, sent, change and resend", () => {
    const def = mkDef();
    const j = mountJoin({ activity: { def } });
    mounted.push(j);
    const send = () => byText(j.host, "Send") as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    for (const t of ["Scope", "Budget", "Team size"]) click(byText(j.host, t));
    expect(send().disabled).toBe(false);
    click(send());
    const mine = () => [...j.doc.getMap(RESPONSES_MAP).values()] as Array<{ data: unknown }>;
    expect(mine().map((e) => e.data)).toEqual([{ order: ["C", "A", "B"] }]);
    expect(j.h1()).toBe("Sent");
    click(byText(j.host, "Change answer"));
    expect([...j.host.querySelectorAll("[data-rank-id]")].map((x) => x.getAttribute("data-rank-id"))).toEqual(["C", "A", "B"]);
    click(j.host.querySelector('[aria-label="Move Budget up"]'));
    click(byText(j.host, "Send"));
    expect(mine().map((e) => e.data)).toEqual([{ order: ["A", "C", "B"] }]);
  });

  it("sent and closed screens show my own ranking; a new item asks to change the answer", () => {
    const def = mkDef();
    const j = mountJoin({ activity: { def } });
    mounted.push(j);
    for (const t of ["Scope", "Budget", "Team size"]) click(byText(j.host, t));
    click(byText(j.host, "Send"));
    expect(j.h1()).toBe("Sent");
    const sentRows = () => [...j.host.querySelectorAll("[data-sent-id]")].map((li) => li.textContent);
    expect(sentRows()).toEqual(["1Scope", "2Budget", "3Team size"]);
    expect(j.text()).not.toContain(RANK_COPY.newItem);
    j.act(() => j.engage.republish(j.activityId, mkDef({ items: [...def.items, { id: "D", text: "Tools" }] })));
    expect(j.text()).toContain(RANK_COPY.newItem);
    expect(sentRows()).toEqual(["1Scope", "2Budget", "3Team size"]);
    j.act(() => j.engage.close(j.activityId));
    expect(j.text()).toContain("This activity is closed.");
    expect(sentRows()).toEqual(["1Scope", "2Budget", "3Team size"]);
    expect(j.text()).not.toContain(RANK_COPY.newItem);
  });
});
