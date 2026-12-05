import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import * as Y from "yjs";
import { createShapeId } from "@open-board/schema";
import { EngageDoc, qaAsk, qaKeys, qaKind, qaLive, type QaDef } from "@open-board/schema/engage";
import { byText, click, render, type } from "../../../test/render";
import { fakeHost } from "../../../app/ui/engage/fakeHost";
import { PANEL_COPY, QaManage, PANEL_REFRESH_MS } from "./Panel";
import { QaEditor, qaEditor } from "./Editor";

const base = (over: Partial<QaDef> = {}): QaDef => ({ ...qaKind.defaults(), title: "Ask", ...over });

let unmounts: Array<() => void> = [];
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  unmounts.forEach((u) => u());
  unmounts = [];
  vi.useRealTimers();
});

function setup(over: Partial<QaDef> = {}, opts: { live?: boolean } = {}) {
  const engage = new EngageDoc(new Y.Doc(), "host");
  const id = createShapeId();
  let def = base(over);
  engage.startSession("s1", "S", { key: "host", name: "Host", color: "#3366ff" });
  engage.open(id, def as never);
  const host = fakeHost();
  host.liveDoc.mockImplementation(() => (opts.live === false ? null : engage));
  host.kindOp.mockImplementation((sid: string, payload: unknown) => engage.kindAction(sid, payload, def));
  const toast = vi.fn();
  const setDef = vi.fn((d: QaDef) => {
    def = d;
    engage.republish(id, d as never);
    view();
  });
  const el = () => (
    <QaManage host={host} id={id} def={def} setDef={setDef} meKey="hostKey" me={{ name: "Host", color: "#3366ff" }} toast={toast} />
  );
  const r = render(el());
  unmounts.push(r.unmount);
  function view() {
    r.rerender(el());
  }
  const tick = () => act(() => void vi.advanceTimersByTime(PANEL_REFRESH_MS + 10));
  const ask = (pk: string, text: string, now = Date.now()) => {
    let qid = "";
    act(() => void (qid = qaAsk(engage, id, pk, text, undefined, { now }).questionId));
    tick();
    return qid;
  };
  const tab = (name: string) => [...r.host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent?.startsWith(name));
  const status = (qid: string) => qaLive(engage, id)!.questions.find((q) => q.id === qid)?.status;
  const btn = (label: string, text: string) => r.host.querySelector<HTMLElement>(`button[aria-label="${label}: ${text}"]`);
  return { engage, id, host, r, setDef, toast, tick, ask, tab, status, btn, get def() { return def; } };
}

describe("Questions panel", () => {
  it("without the session in this tab says so", () => {
    const s = setup({}, { live: false });
    expect(s.r.host.textContent).toContain(PANEL_COPY.noSession);
  });

  it("tabs and counts; Review hidden with moderation off and nothing pending", () => {
    const s = setup();
    s.ask("p1", "One");
    s.ask("p2", "Two");
    expect(s.tab("Review")).toBeUndefined();
    expect(s.tab("Live")!.textContent).toBe("Live (2)");
    expect(s.tab("Answered")!.textContent).toBe("Answered (0)");
    const m = setup({ moderation: true });
    m.ask("p1", "Waiting");
    expect(m.tab("Review")!.textContent).toBe("Review (1)");
  });

  it("Approve, Hide, Answered, Restore, Show now, Stop showing write the keys", () => {
    const s = setup({ moderation: true });
    const qid = s.ask("p1", "Approve me");
    click(s.tab("Review"));
    click(s.btn(PANEL_COPY.approve, "Approve me"));
    expect(s.status(qid)).toBe("live");
    expect(s.engage.responses.get(`${s.id}|mod|${qaKeys.status(qid)}`)).toMatchObject({ data: { t: "mod", status: "live" } });
    s.tick();
    click(s.tab("Live"));
    click(s.btn(PANEL_COPY.showNow, "Approve me"));
    s.tick();
    expect(qaLive(s.engage, s.id)!.current).toBe(qid);
    expect(s.r.host.querySelector(".ob-qa-now")!.textContent).toContain("Approve me");
    click(s.btn(PANEL_COPY.stopShowing, "Approve me"));
    s.tick();
    expect(qaLive(s.engage, s.id)!.current).toBeNull();
    click(s.btn(PANEL_COPY.answered, "Approve me"));
    s.tick();
    expect(s.status(qid)).toBe("answered");
    click(s.tab("Answered"));
    click(s.btn(PANEL_COPY.restore, "Approve me"));
    s.tick();
    expect(s.status(qid)).toBe("live");
    click(s.tab("Live"));
    click(s.btn(PANEL_COPY.hide, "Approve me"));
    s.tick();
    expect(s.status(qid)).toBe("hidden");
  });

  it('"Answered, show next" does both and picks the top live question', () => {
    const s = setup();
    const a = s.ask("p1", "First", 1000);
    const b = s.ask("p2", "Second", 2000);
    act(() => s.engage.kindAction(s.id, { op: "highlight", questionId: a }, s.def));
    s.tick();
    click(byText(s.r.host, PANEL_COPY.answeredNext));
    s.tick();
    expect(s.status(a)).toBe("answered");
    expect(qaLive(s.engage, s.id)!.current).toBe(b);
  });

  it("Next question is disabled with no live question", () => {
    const s = setup();
    expect(byText(s.r.host, PANEL_COPY.next)!.hasAttribute("disabled")).toBe(true);
    s.ask("p1", "Now one");
    expect(byText(s.r.host, PANEL_COPY.next)!.hasAttribute("disabled")).toBe(false);
  });

  it("review on stamps live questions; off with pending asks first", () => {
    const s = setup();
    const early = s.ask("p1", "Early");
    click(s.r.host.querySelector('input[type="checkbox"]'));
    expect(s.host.kindOp).toHaveBeenCalledWith(s.id, { op: "stamp_live" });
    expect(s.def.moderation).toBe(true);
    s.ask("p2", "Later");
    expect(s.status(early)).toBe("live");
    click(s.r.host.querySelector('input[type="checkbox"]'));
    expect(s.r.host.textContent).toContain(PANEL_COPY.turnOffReview(1));
    expect(s.def.moderation).toBe(true);
    click(byText(s.r.host, PANEL_COPY.turnOff));
    expect(s.def.moderation).toBe(false);
  });

  it("sort switch writes def.sort", () => {
    const s = setup();
    s.ask("p1", "One");
    click(byText(s.r.host, "Recent"));
    expect(s.setDef).toHaveBeenCalledWith(expect.objectContaining({ sort: "recent" }));
  });

  it("host ask field only with presenterCanAnswer", () => {
    expect(setup().r.host.querySelector("#ob-qa-host-ask")).toBeNull();
    const s = setup({ presenterCanAnswer: true });
    type(s.r.host.querySelector("#ob-qa-host-ask"), "From the host");
    click(byText(s.r.host, PANEL_COPY.ask));
    s.tick();
    expect(qaLive(s.engage, s.id)!.questions.map((q) => q.author)).toEqual(["hostKey"]);
  });

  it("a refused op toasts", () => {
    const s = setup();
    s.host.kindOp.mockImplementation(() => {
      throw new Error("unknown question");
    });
    s.ask("p1", "Gone soon");
    click(s.btn(PANEL_COPY.hide, "Gone soon"));
    expect(s.toast).toHaveBeenCalledWith("Unknown question");
  });
});

describe("Q&A editor fields", () => {
  it("writes each setting; review on while live stamps first", () => {
    const engage = new EngageDoc(new Y.Doc(), "host");
    const id = createShapeId();
    engage.startSession("s1", "S", { key: "host", name: "Host", color: "#3366ff" });
    engage.open(id, base() as never);
    const host = fakeHost();
    host.liveDoc.mockImplementation(() => engage);
    const onChange = vi.fn();
    const r = render(<QaEditor def={base()} onChange={onChange} activityId={id} host={host} />);
    unmounts.push(r.unmount);
    const boxes = r.host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    click(boxes[0]);
    expect(host.kindOp).toHaveBeenCalledWith(id, { op: "stamp_live" });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ moderation: true }));
    click(boxes[1]);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ upvotes: false }));
    const sel = r.host.querySelector<HTMLSelectElement>("#ob-qa-per")!;
    act(() => {
      sel.value = "3";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxPerPerson: 3 }));
    expect(qaEditor.manageBadge!({ counts: { pending: 4 } })).toBe(4);
    expect(qaEditor.manageBadge!(null)).toBe(0);
  });

  it("review off with waiting questions asks first, like the panel", () => {
    const engage = new EngageDoc(new Y.Doc(), "host");
    const id = createShapeId();
    const d = base({ moderation: true });
    engage.startSession("s1", "S", { key: "host", name: "Host", color: "#3366ff" });
    engage.open(id, d as never);
    act(() => void qaAsk(engage, id, "p1", "Waiting one", undefined));
    act(() => void qaAsk(engage, id, "p2", "Waiting two", undefined));
    const host = fakeHost();
    host.liveDoc.mockImplementation(() => engage);
    const onChange = vi.fn();
    const r = render(<QaEditor def={d} onChange={onChange} activityId={id} host={host} />);
    unmounts.push(r.unmount);
    click(r.host.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    expect(onChange).not.toHaveBeenCalled();
    expect(r.host.textContent).toContain("2 waiting questions will become visible. Turn off review?");
    click(byText(r.host, "Cancel"));
    expect(onChange).not.toHaveBeenCalled();
    click(r.host.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    click(byText(r.host, "Turn off review"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ moderation: false }));
  });

  it("review off with nothing waiting (or no live session) needs no confirm", () => {
    const host = fakeHost();
    host.liveDoc.mockImplementation(() => null);
    const onChange = vi.fn();
    const r = render(<QaEditor def={base({ moderation: true })} onChange={onChange} activityId={createShapeId()} host={host} />);
    unmounts.push(r.unmount);
    click(r.host.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ moderation: false }));
  });
});
