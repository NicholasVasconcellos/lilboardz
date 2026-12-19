import { act, StrictMode, useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getKind, MatrixDef, matrixKind, RESPONSES_MAP, type ResponseEnvelope } from "@open-board/schema/engage";
import { byText, click, render, type } from "../../../test/render";
import { mountJoin } from "../../../join/testing";
import { joinKinds } from "../join";
import { DRAFT_PREFIX, loadDraft, MatrixParticipant, MatrixParticipantResults, MatrixSentNotice, MX } from "./Participant";

const def = (over: Partial<MatrixDef> = {}): MatrixDef => ({ ...MatrixDef.parse(matrixKind.examples.def), ...over });

let mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
});
beforeAll(() => {
  expect(getKind("matrix")).toBeTruthy();
  expect(joinKinds.get("matrix")).toBeTruthy();
});
afterAll(() => vi.restoreAllMocks());

function mount(d = def(), value: unknown = null) {
  const onChange = vi.fn();
  const r = render(<MatrixParticipant def={d} value={value as never} onChange={onChange} disabled={false} />);
  mounted.push(r);
  const el = r.host;
  return {
    el, onChange, r,
    sliders: () => [...el.querySelectorAll<HTMLInputElement>('input[type="range"]')],
    btn: (t: string) => byText(el, t) as HTMLButtonElement | null,
    h2: () => el.querySelector("h2")?.textContent ?? "",
    last: () => onChange.mock.calls.at(-1)?.[0],
  };
}

function pointer(el: Element, type: string, x: number, y: number) {
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  });
}

describe("MatrixParticipant", () => {
  it("renders progress, item text and labelled sliders", () => {
    const m = mount();
    expect(m.el.textContent).toContain("Item 1 of 3");
    expect(m.h2()).toContain("Dark mode");
    const [sx, sy] = m.sliders();
    expect(sx!.getAttribute("aria-label")).toBe("Effort for Dark mode");
    expect(sy!.getAttribute("aria-label")).toBe("Impact for Dark mode");
    expect(sx!.getAttribute("aria-valuetext")).toBe("50 of 100, between Low and High");
    expect(m.el.querySelector('[data-testid="matrix-grid"]')!.getAttribute("aria-hidden")).toBe("true");
    expect(m.el.querySelector('[role="progressbar"]')).not.toBeNull();
  });

  it("Next is disabled until placed; one slider sets the other axis to 50", () => {
    const m = mount();
    expect(m.btn(MX.next)!.disabled).toBe(true);
    type(m.sliders()[0], "70");
    expect(m.btn(MX.next)!.disabled).toBe(false);
    expect(m.last()).toEqual({ places: [["dark01", 70, 50]] });
  });

  it("Keep in the middle places at 50/50", () => {
    const m = mount();
    click(m.btn(MX.middle));
    expect(m.last()).toEqual({ places: [["dark01", 50, 50]] });
    expect(m.btn(MX.middle)).toBeNull();
  });

  it("tap and drag on the grid; past the edge clamps", () => {
    const m = mount();
    const grid = m.el.querySelector('[data-testid="matrix-grid"]')!;
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200, x: 0, y: 0, toJSON() {} });
    pointer(grid, "pointerdown", 50, 50);
    expect(m.last()).toEqual({ places: [["dark01", 25, 75]] });
    pointer(grid, "pointermove", 999, -40);
    expect(m.last()).toEqual({ places: [["dark01", 100, 100]] });
    pointer(grid, "pointerup", 0, 0);
    pointer(grid, "pointermove", 10, 10);
    expect(m.last()).toEqual({ places: [["dark01", 100, 100]] });
  });

  it("skip shown unless requireAll; requireAll blocks Next and the value", () => {
    const m = mount();
    expect(m.btn(MX.skip)).not.toBeNull();
    const r = mount(def({ requireAll: true }));
    expect(r.btn(MX.skip)).toBeNull();
    expect(r.el.textContent).toContain(MX.mustPlace);
    click(r.btn(MX.middle));
    expect(r.last()).toBeNull(); // still 2 items missing
  });

  it("walks to review; review lists placed and skipped items and returns to an item", () => {
    const m = mount();
    type(m.sliders()[1], "80");
    click(m.btn(MX.next));
    expect(m.h2()).toContain("Offline export");
    click(m.btn(MX.skip));
    type(m.sliders()[0], "10");
    click(m.btn(MX.review));
    expect(m.h2()).toBe(MX.check);
    expect(m.el.textContent).toContain("Effort 50 · Impact 80");
    expect(m.el.textContent).toContain(MX.skipped);
    expect(m.last()).toEqual({ places: [["dark01", 50, 80], ["tmpl01", 10, 50]] });
    // integers only, item order
    for (const [, x, y] of m.last().places) expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
    click(m.el.querySelector('[aria-label="Edit Offline export"]'));
    expect(m.h2()).toContain("Offline export");
    expect(document.activeElement).toBe(m.el.querySelector("h2"));
  });

  it("review with nothing placed says so and the value is null", () => {
    const m = mount();
    click(m.btn(MX.skip));
    click(m.btn(MX.skip));
    click(m.btn(MX.skip));
    expect(m.el.textContent).toContain(MX.nothing);
    expect(m.last()).toBeNull();
  });

  it("an existing value starts at the review", () => {
    const m = mount(def(), { places: [["offl01", 5, 6]] });
    expect(m.h2()).toBe(MX.check);
    expect(m.last()).toEqual({ places: [["offl01", 5, 6]] });
  });

  it("an item removed by the host: no crash, progress recalculates", () => {
    const d = def();
    const m = mount(d, null);
    type(m.sliders()[0], "30");
    m.r.rerender(<MatrixParticipant def={{ ...d, items: d.items.slice(1) }} value={null} onChange={m.onChange} disabled={false} />);
    expect(m.el.textContent).toContain("Item 1 of 2");
    expect(m.last()).toBeNull();
  });

  it("item text is rendered as text", () => {
    const evil = "<img src=x onerror=1>";
    const m = mount(def({ items: [{ id: "evil01", text: evil, color: "red" }] }));
    expect(m.el.querySelector("img")).toBeNull();
    expect(m.h2()).toContain(evil);
  });
});

describe("matrix draft (localStorage, per revision)", () => {
  afterEach(() => localStorage.clear());
  const mountSeed = (seed: string, d = def(), value: unknown = null) => {
    const onChange = vi.fn();
    const r = render(<MatrixParticipant def={d} value={value as never} onChange={onChange} disabled={false} seed={seed} />);
    mounted.push(r);
    return { el: r.host, onChange, r };
  };

  it("placements survive a reload and come back at the review", () => {
    const a = mountSeed("k|act|0");
    type(a.el.querySelectorAll<HTMLInputElement>('input[type="range"]')[0], "70");
    a.r.unmount();
    mounted = mounted.filter((m) => m !== a.r);
    expect(JSON.parse(localStorage.getItem(`${DRAFT_PREFIX}k|act|0`)!)).toMatchObject({ places: [["dark01", 70, 50]] });
    const b = mountSeed("k|act|0");
    expect(b.el.querySelector("h2")!.textContent).toBe(MX.check);
    expect(b.onChange.mock.calls.at(-1)?.[0]).toEqual({ places: [["dark01", 70, 50]] });
  });

  it("a new revision (host reset) starts fresh and drops the old draft; bad drafts are ignored", () => {
    localStorage.setItem(`${DRAFT_PREFIX}k|act|0`, JSON.stringify({ places: [["dark01", 70, 50]] }));
    const a = mountSeed("k|act|1");
    expect(a.el.textContent).toContain("Item 1 of 3");
    type(a.el.querySelectorAll<HTMLInputElement>('input[type="range"]')[0], "10");
    expect(localStorage.getItem(`${DRAFT_PREFIX}k|act|0`)).toBeNull();
    localStorage.setItem(`${DRAFT_PREFIX}k|other|0`, JSON.stringify({ places: [["dark01", 999, 50]] }));
    const b = mountSeed("k|other|0");
    expect(b.el.textContent).toContain("Item 1 of 3");
    expect(loadDraft("k|other|0", def())).toBeNull();
  });

  it("a sent answer (Change answer) wins over the draft", () => {
    localStorage.setItem(`${DRAFT_PREFIX}k|act|0`, JSON.stringify({ places: [["dark01", 70, 50]] }));
    const a = mountSeed("k|act|0", def(), { places: [["tmpl01", 5, 5]] });
    expect(a.onChange.mock.calls.at(-1)?.[0]).toEqual({ places: [["tmpl01", 5, 5]] });
  });
});

describe("matrix new items banner", () => {
  afterEach(() => localStorage.clear());
  const render2 = (d: MatrixDef, value: unknown = null, seed = "k|act|0") => {
    const r = render(<MatrixParticipant def={d} value={value as never} onChange={vi.fn()} disabled={false} seed={seed} />);
    mounted.push(r);
    return r;
  };

  it("items added after this person answered get a banner that goes to the first one", () => {
    localStorage.setItem(`${DRAFT_PREFIX}k|act|0`, JSON.stringify({ places: [["dark01", 70, 50]], seen: ["dark01", "offl01"] }));
    const r = render2(def(), { places: [["dark01", 70, 50]] });
    expect(r.host.querySelector("h2")!.textContent).toBe(MX.check);
    expect(r.host.querySelector(".ob-mx-banner")!.textContent).toContain("1 new item to place");
    click(byText(r.host, "Place it"));
    expect(r.host.querySelector("h2")!.textContent).toContain("Templates");
    expect(r.host.querySelector(".ob-mx-banner")).toBeNull();
    expect(JSON.parse(localStorage.getItem(`${DRAFT_PREFIX}k|act|0`)!).seen).toContain("tmpl01");
  });

  // Sent screen "Place it" -> answer form, the way the join page (StrictMode) mounts it.
  function SentThenForm({ seed, open = true }: { seed: string; open?: boolean }) {
    const [editing, setEditing] = useState(false);
    const sent = { places: [["dark01", 70, 50]] };
    if (editing && open) return <MatrixParticipant def={def()} value={sent as never} onChange={() => {}} disabled={false} seed={seed} />;
    return <MatrixSentNotice def={def()} mine={sent} state="open" canChange seed={seed} onChange={() => setEditing(true)} />;
  }

  it("Place it opens the new item under StrictMode too (#204 review)", () => {
    localStorage.setItem(`${DRAFT_PREFIX}k|act|1`, JSON.stringify({ places: [["dark01", 70, 50]], seen: ["dark01", "offl01"] }));
    const r = render(<StrictMode><SentThenForm seed="k|act|1" /></StrictMode>);
    mounted.push(r);
    click(byText(r.host, "Place it"));
    expect(r.host.querySelector("h2")!.textContent).toContain("Templates");
    localStorage.clear();
  });

  it("a Place it that never reached the form does not leak into the next one (#204 review)", () => {
    localStorage.setItem(`${DRAFT_PREFIX}k|act|2`, JSON.stringify({ places: [["dark01", 70, 50]], seen: ["dark01", "offl01"] }));
    // Form never mounts (activity closed in between).
    const a = render(<SentThenForm seed="k|act|2" open={false} />);
    click(byText(a.host, "Place it"));
    a.unmount();
    // Back on the sent screen later; plain "Change answer" opens the review, not the new item.
    const b = render(<SentThenForm seed="k|act|2" />);
    mounted.push(b);
    b.unmount();
    mounted.pop();
    const c = render2(def(), { places: [["dark01", 70, 50]] }, "k|act|2");
    expect(c.host.querySelector("h2")!.textContent).toBe(MX.check);
    localStorage.clear();
  });

  it("an item added while answering shows the banner; nothing placed yet or no draft: none", () => {
    const two = def({ items: def().items.slice(0, 2) });
    const r = render2(two);
    expect(r.host.querySelector(".ob-mx-banner")).toBeNull();
    type(r.host.querySelectorAll<HTMLInputElement>('input[type="range"]')[0], "30");
    r.rerender(<MatrixParticipant def={def()} value={null} onChange={vi.fn()} disabled={false} seed="k|act|0" />);
    expect(r.host.querySelector(".ob-mx-banner")!.textContent).toContain("1 new item to place");
    localStorage.clear();
    const fresh = render(<MatrixParticipant def={def()} value={{ places: [["dark01", 1, 1]] } as never} onChange={vi.fn()} disabled={false} seed="k|act|9" />);
    mounted.push(fresh);
    expect(fresh.host.querySelector(".ob-mx-banner")).toBeNull();
  });
});

describe("MatrixParticipantResults", () => {
  const results = {
    kind: "matrix" as const, respondents: 2,
    items: [
      { id: "dark01", n: 2, x: 25, y: 85, sx: 5, sy: 5 },
      { id: "offl01", n: 0, x: null, y: null, sx: 0, sy: 0 },
      { id: "tmpl01", n: 1, x: 30, y: 40, sx: 0, sy: 0 },
    ],
  };
  it("markers for items with answers, legend and hidden table", () => {
    const r = render(<MatrixParticipantResults def={def()} results={results} />);
    mounted.push(r);
    expect(r.host.querySelectorAll(".ob-mx-dot")).toHaveLength(2);
    expect(r.host.textContent).toContain("Effort 25 · Impact 85 · 2 answers");
    const cells = [...r.host.querySelectorAll("table tbody tr")].map((tr) => tr.textContent);
    expect(cells[0]).toBe("Dark mode25852");
  });
  it("own placements show as You rings and in the legend; bad mine is ignored", () => {
    const r = render(<MatrixParticipantResults def={def()} results={results} mine={{ places: [["dark01", 20, 90], ["gone01", 1, 1]] }} />);
    mounted.push(r);
    const rings = r.host.querySelectorAll<HTMLElement>(".ob-mx-ring");
    expect(rings).toHaveLength(1);
    expect(rings[0]!.style.left).toBe("20%");
    expect(rings[0]!.textContent).toBe("");
    expect(r.host.textContent).toContain("You: Effort 20 · Impact 90");
    const bad = render(<MatrixParticipantResults def={def()} results={results} mine={{ places: [["dark01", 500, 1]] }} />);
    mounted.push(bad);
    expect(bad.host.querySelectorAll(".ob-mx-ring")).toHaveLength(0);
    expect(bad.host.textContent).not.toContain("You:");
  });
  it("0 answers", () => {
    const r = render(<MatrixParticipantResults def={def()} results={{ ...results, respondents: 0 }} />);
    mounted.push(r);
    expect(r.host.textContent).toBe(MX.noAnswers);
  });
});

describe("matrix on the join page", () => {
  it("place, send, sent; change and re-send", () => {
    const j = mountJoin({ activity: { def: def() as never } });
    mounted.push(j);
    const sl = () => [...j.host.querySelectorAll<HTMLInputElement>('input[type="range"]')];
    expect((byText(j.host, "Send") as HTMLButtonElement).disabled).toBe(true);
    type(sl()[0], "20");
    click(byText(j.host, "Send"));
    expect(j.h1()).toBe("Sent");
    const entries = () => [...j.doc.getMap(RESPONSES_MAP).values()] as ResponseEnvelope[];
    expect(entries()[0]!.data).toEqual({ places: [["dark01", 20, 50]] });
    click(byText(j.host, "Change answer"));
    expect(j.host.querySelector("h2")!.textContent).toBe(MX.check);
    click(j.host.querySelector('[aria-label="Edit Dark mode"]'));
    type(sl()[1], "90");
    click(byText(j.host, "Send"));
    expect(entries()).toHaveLength(1);
    expect(entries()[0]!.data).toEqual({ places: [["dark01", 20, 90]] });
  });
  it("sent screen: items the host adds get a banner; Place it opens that item, then the review (#134)", () => {
    localStorage.clear();
    const two = def({ items: def().items.slice(0, 2) });
    const j = mountJoin({ activity: { def: two as never } });
    mounted.push(j);
    const sl = () => [...j.host.querySelectorAll<HTMLInputElement>('input[type="range"]')];
    type(sl()[0], "20");
    click(byText(j.host, "Send"));
    expect(j.h1()).toBe("Sent");
    expect(j.host.querySelector(".ob-mx-banner")).toBeNull();
    j.act(() => j.engage.republish(j.activityId, def() as never));
    const banner = j.host.querySelector(".ob-mx-banner")!;
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.textContent).toContain("1 new item to place");
    click(byText(j.host, "Place it"));
    const h2 = j.host.querySelector("h2")!;
    expect(h2.textContent).toContain("Templates");
    expect(document.activeElement).toBe(h2);
    expect(byText(j.host, "Review")).toBeTruthy();
    type(sl()[1], "75");
    click(byText(j.host, "Review"));
    expect(j.host.querySelector("h2")!.textContent).toBe(MX.check);
    click(byText(j.host, "Send"));
    const entries = [...j.doc.getMap(RESPONSES_MAP).values()] as ResponseEnvelope[];
    expect(entries).toHaveLength(1);
    expect(entries[0]!.data).toEqual({ places: [["dark01", 20, 50], ["tmpl01", 50, 75]] });
    expect(j.h1()).toBe("Sent");
    expect(j.host.querySelector(".ob-mx-banner")).toBeNull();
    // Closed: nothing to place any more.
    j.act(() => j.engage.republish(j.activityId, def({ items: [...def().items, { id: "more01", text: "More", color: "red" }] }) as never));
    expect(j.host.querySelector(".ob-mx-banner")).not.toBeNull();
    j.act(() => j.engage.close(j.activityId));
    expect(j.host.querySelector(".ob-mx-banner")).toBeNull();
    localStorage.clear();
  });
  it("closed activity: no inputs", () => {
    const j = mountJoin({ activity: { def: def() as never } });
    mounted.push(j);
    j.act(() => j.engage.close(j.activityId));
    expect(j.text()).toContain("This activity is closed.");
    expect(j.host.querySelector('input[type="range"]')).toBeNull();
  });
});
