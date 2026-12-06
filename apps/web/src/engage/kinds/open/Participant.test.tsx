import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenDef, RESPONSES_MAP, openSend, openSetHidden, type ResponseEnvelope } from "@open-board/schema/engage";
import { byText, click, type } from "../../../test/render";
import { mountJoin } from "../../../join/testing";
import { OPEN_COPY, SEND_GAP_MS, SYNC_SETTLE_MS } from "./Participant";

const def = (over: Record<string, unknown> = {}) => OpenDef.parse({ kind: "open", title: "What slowed us down?", ...over });

let mounted: Array<{ unmount(): void }> = [];
function mount(over: Record<string, unknown> = {}, name?: string) {
  const j = mountJoin({ activity: { def: def(over) as never }, name });
  mounted.push(j);
  return j;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => setTimeout(() => f(0), 0));
});
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const area = (j: ReturnType<typeof mountJoin>) => j.host.querySelector("textarea")!;
const sendBtn = (j: ReturnType<typeof mountJoin>) => byText(j.host, OPEN_COPY.send) as HTMLButtonElement | null;
const answers = (j: ReturnType<typeof mountJoin>) =>
  [...j.doc.getMap(RESPONSES_MAP).entries()].filter(([k]) => k.split("|").length === 3 && !k.includes("|like|") && !k.includes("|mod|")) as Array<[string, ResponseEnvelope<{ text: string }>]>;
function send(j: ReturnType<typeof mountJoin>, text: string) {
  type(area(j), text);
  click(sendBtn(j));
  advance(SEND_GAP_MS);
}

describe("open-ended join screen", () => {
  it("renders question, labelled textarea, counter and slots", () => {
    const j = mount();
    expect(j.h1()).toBe("What slowed us down?");
    expect(area(j).getAttribute("aria-label")).toBe("What slowed us down?");
    expect(j.text()).toContain("0/300");
    expect(j.text()).toContain("You can send 3 more.");
    expect(j.text()).toContain("Answers are anonymous.");
  });
  it("Send disabled for empty and whitespace-only input", () => {
    const j = mount();
    expect(sendBtn(j)!.disabled).toBe(true);
    type(area(j), "   \n ");
    expect(sendBtn(j)!.disabled).toBe(true);
  });
  it("input past 300 is cut with a note", () => {
    const j = mount();
    type(area(j), "x".repeat(320));
    expect(area(j).value).toHaveLength(300);
    expect(j.text()).toContain(OPEN_COPY.shortened);
  });
  it("send writes one cleaned answer, shows Sent., clears, lists it; duplicate refused", () => {
    const j = mount();
    send(j, "  Too   many meetings ");
    const rs = answers(j);
    expect(rs).toHaveLength(1);
    expect(rs[0]![1].data.text).toBe("Too many meetings");
    expect(rs[0]![1].name).toBeUndefined();
    expect(area(j).value).toBe("");
    expect(j.text()).toContain("Your answers");
    expect(j.text()).toContain("You can send 2 more.");
    send(j, "too many MEETINGS");
    expect(j.text()).toContain(OPEN_COPY.duplicate);
    expect(answers(j)).toHaveLength(1);
  });
  it("shows Sent. right after sending", () => {
    const j = mount();
    type(area(j), "hello");
    click(sendBtn(j));
    expect(j.text()).toContain(OPEN_COPY.sent);
    expect(sendBtn(j)!.disabled).toBe(true); // 2 s throttle
  });
  it("at the limit the form is replaced; Remove brings it back", () => {
    const j = mount({ maxPerPerson: 1 });
    send(j, "one");
    expect(j.host.querySelector("textarea")).toBeNull();
    expect(j.text()).toContain("You've sent all 1 answer.");
    click(j.host.querySelector('[aria-label="Remove answer: one"]'));
    expect(answers(j)).toHaveLength(0);
    expect(j.host.querySelector("textarea")).not.toBeNull();
  });
  it("named: envelope has the name and the line says so", () => {
    const j = mount({ anonymous: false }, "Ana");
    expect(j.text()).toContain("Sending as Ana.");
    send(j, "hi");
    expect(answers(j)[0]![1].name).toBe("Ana");
  });
  it("hidden results: no wall; shown: wall lists others' answers", () => {
    const j = mount({ hideResults: true });
    j.act(() => void openSend(j.engage, j.activityId, "other1", "their answer"));
    expect(j.text()).toContain(OPEN_COPY.resultsHidden);
    expect(j.text()).not.toContain("their answer");
    j.act(() => j.engage.setHidden(j.activityId, false));
    expect(j.text()).toContain("Everyone's answers (1)");
    expect(j.text()).toContain("their answer");
  });
  it("closed: form gone, closed line, no Remove", () => {
    const j = mount();
    send(j, "mine");
    j.act(() => j.engage.close(j.activityId));
    expect(j.host.querySelector("textarea")).toBeNull();
    expect(j.text()).toContain(OPEN_COPY.closed);
    expect(j.host.querySelector('[aria-label^="Remove answer"]')).toBeNull();
    expect(j.text()).toContain("mine");
  });
  it("reset clears my list", () => {
    const j = mount();
    send(j, "mine");
    j.act(() => {
      j.engage.close(j.activityId);
      j.engage.reset(j.activityId);
      j.engage.open(j.activityId, def() as never);
    });
    expect(j.text()).not.toContain("Your answers");
    expect(j.text()).toContain("You can send 3 more.");
  });
  it("offline: answer shows Waiting to send", () => {
    const j = mount();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    send(j, "queued");
    expect(j.text()).toContain(OPEN_COPY.waiting);
  });
  it("offline, then closed before sending: the queued answer is dropped", () => {
    const j = mount();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    send(j, "queued");
    expect(answers(j)).toHaveLength(1);
    j.act(() => j.engage.close(j.activityId));
    expect(answers(j)).toHaveLength(0);
    expect(j.text()).toContain(OPEN_COPY.droppedClosed);
  });
  it("back online, closed state syncs after the peer connects: the queued answer is still dropped", () => {
    const j = mount();
    const nav = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    send(j, "queued");
    nav.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event("online")));
    j.act(() => j.client.flush());
    expect(j.text()).toContain(OPEN_COPY.waiting);
    j.act(() => j.engage.close(j.activityId));
    expect(answers(j)).toHaveLength(0);
    expect(j.text()).toContain(OPEN_COPY.droppedClosed);
  });
  it("back online and still open after the settle time: the queued answer counts as sent", () => {
    const j = mount();
    const nav = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    send(j, "queued");
    nav.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event("online")));
    advance(SYNC_SETTLE_MS * 2);
    expect(j.text()).not.toContain(OPEN_COPY.waiting);
    j.act(() => j.engage.close(j.activityId));
    expect(answers(j)).toHaveLength(1);
    expect(j.text()).not.toContain(OPEN_COPY.droppedClosed);
  });
  it("sent in the no-peers grace period (online but not connected): tracked as waiting and dropped on close", () => {
    const j = mount();
    vi.spyOn(j.client, "connected").mockReturnValue(false);
    expect(j.client.getView().online).toBe(true);
    send(j, "grace");
    expect(j.text()).toContain(OPEN_COPY.waiting);
    j.act(() => j.engage.close(j.activityId));
    expect(answers(j)).toHaveLength(0);
    expect(j.text()).toContain(OPEN_COPY.droppedClosed);
  });
  it("runs as the kind's LiveScreen: reactions bar once an answer is sent (J6), not before or after close", () => {
    const j = mount();
    const bar = () => j.host.querySelector(".ob-join-reactions");
    expect(bar()).toBeNull();
    send(j, "first");
    expect(bar()).not.toBeNull();
    j.act(() => j.engage.close(j.activityId));
    expect(bar()).toBeNull();
  });
  it("Enter while composing (IME) does not send", () => {
    const j = mount();
    type(area(j), "かな");
    act(() => void area(j).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true })));
    expect(answers(j)).toHaveLength(0);
    // Safari: the confirming Enter comes with keyCode 229 and isComposing false.
    act(() => void area(j).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true })));
    expect(answers(j)).toHaveLength(0);
    act(() => void area(j).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(answers(j)).toHaveLength(1);
  });
  it("hidden by the host: tag, no Remove, still counts", () => {
    const j = mount({ maxPerPerson: 1 });
    send(j, "spam");
    const id = answers(j)[0]![0].split("|")[2]!;
    j.act(() => openSetHidden(j.engage, j.activityId, id, true));
    expect(j.text()).toContain(OPEN_COPY.hiddenByHost);
    expect(j.host.querySelector('[aria-label^="Remove answer"]')).toBeNull();
    expect(j.host.querySelector("textarea")).toBeNull();
  });
  it("likes: toggles aria-pressed and writes my like list; none on own; none when off", () => {
    const j = mount({ likes: true });
    j.act(() => void openSend(j.engage, j.activityId, "other1", "theirs"));
    send(j, "mine");
    const likeBtns = () => [...j.host.querySelectorAll<HTMLButtonElement>(".ob-open-like")];
    expect(likeBtns()).toHaveLength(1);
    click(likeBtns()[0]);
    expect(likeBtns()[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(likeBtns()[0]!.getAttribute("aria-label")).toBe("Like. 1 like.");
    const likeKey = [...j.doc.getMap(RESPONSES_MAP).keys()].find((k) => k.includes("|like|"));
    expect(likeKey).toBeTruthy();
    click(likeBtns()[0]);
    expect(likeBtns()[0]!.getAttribute("aria-pressed")).toBe("false");
    const off = mount();
    off.act(() => void openSend(off.engage, off.activityId, "other1", "theirs"));
    expect(off.host.querySelectorAll(".ob-open-like")).toHaveLength(0);
  });
  it("answer markup renders as text", () => {
    const j = mount();
    j.act(() => void openSend(j.engage, j.activityId, "other1", "<img src=x onerror=alert(1)>"));
    expect(j.host.querySelector("img")).toBeNull();
    expect(j.text()).toContain("<img src=x onerror=alert(1)>");
  });
});
