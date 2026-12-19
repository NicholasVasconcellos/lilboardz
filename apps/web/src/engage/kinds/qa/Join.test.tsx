import { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RESPONSES_MAP, qaAsk, qaKind, qaKeys, registerKind, type QaDef, type ResponseEnvelope } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { joinKinds } from "../join";
import { testJoin } from "../test/Participant";
import { createShapeId } from "@open-board/schema";
import { byText, click, type } from "../../../test/render";
import { mountJoin } from "../../../join/testing";
import { QA_JOIN_COPY, VOTE_COALESCE_MS } from "./JoinScreen";
import { loadQaScreen } from "./Join";

const def = (over: Partial<QaDef> = {}): QaDef => ({ ...qaKind.defaults(), title: "Ask the team", ...over });

let mounted: Array<{ unmount(): void }> = [];
function mount(over: Partial<QaDef> = {}, opts: Parameters<typeof mountJoin>[0] = {}) {
  const j = mountJoin({ activity: { def: def(over) }, ...opts });
  mounted.push(j);
  const tick = (ms = 300) => act(() => void vi.advanceTimersByTime(ms));
  const q = (sel: string) => j.host.querySelector<HTMLElement>(sel);
  const rows = () => [...j.host.querySelectorAll(".ob-qa-jrow .ob-qa-jtext")].map((e) => e.textContent);
  const keys = () => [...j.doc.getMap(RESPONSES_MAP).keys()];
  const other = (pk: string, text: string, now = Date.now() - 1000) => {
    let id = "";
    j.act(() => void (id = qaAsk(j.engage, j.activityId, pk, text, undefined, { now }).questionId));
    tick();
    return id;
  };
  const op = (payload: Record<string, unknown>) => {
    j.act(() => j.engage.kindAction(j.activityId, payload));
    tick();
  };
  const openComposer = () => click(byText(j.host, QA_JOIN_COPY.ask));
  const ask = (text: string) => {
    openComposer();
    type(q(".ob-qa-area"), text);
    click(byText(j.host, QA_JOIN_COPY.send));
    tick();
  };
  const tab = (name: string) => click([...j.host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent?.startsWith(name)));
  return { ...j, tick, q, rows, keys, other, op, ask, openComposer, tab };
}

beforeAll(async () => {
  await loadQaScreen();
});
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  vi.useRealTimers();
});

describe("Q&A join screen", () => {
  it("renders title, empty state and Ask a question while no other activity is current", () => {
    const j = mount();
    expect(j.h1()).toBe("Ask the team");
    expect(j.text()).toContain(QA_JOIN_COPY.empty.questions);
    expect(byText(j.host, QA_JOIN_COPY.ask)).not.toBeNull();
  });

  it("composer: counter, stops at maxLength, Send disabled when empty, newlines become spaces", () => {
    const j = mount({ maxLength: 50 });
    j.openComposer();
    expect(j.text()).toContain("0 / 50");
    expect(byText(j.host, QA_JOIN_COPY.send)!.hasAttribute("disabled")).toBe(true);
    type(j.q(".ob-qa-area"), "a\nb");
    expect((j.q(".ob-qa-area") as HTMLTextAreaElement).value).toBe("a b");
    type(j.q(".ob-qa-area"), "x".repeat(80));
    expect((j.q(".ob-qa-area") as HTMLTextAreaElement).value).toHaveLength(50);
    expect(j.text()).toContain("50 / 50");
    expect(byText(j.host, QA_JOIN_COPY.send)!.hasAttribute("disabled")).toBe(false);
  });

  it("send (moderation off): entry with the right key and envelope; toast; in Questions and Mine", () => {
    const j = mount();
    j.ask("When do we ship?");
    const k = j.keys().find((x) => x.startsWith(`${j.activityId}|${j.client.key}|`))!;
    expect(k).toBeTruthy();
    const env = j.doc.getMap(RESPONSES_MAP).get(k) as ResponseEnvelope;
    expect(env).toMatchObject({ rev: 0, data: { t: "q", text: "When do we ship?" } });
    expect(env.name).toBeUndefined();
    expect(j.text()).toContain(QA_JOIN_COPY.sent);
    expect(j.rows()).toEqual(["When do we ship?"]);
    j.tab("Mine");
    expect(j.text()).toContain(QA_JOIN_COPY.status.live);
  });

  it("send (moderation on): review toast, chip Waiting for review, not in Questions", () => {
    const j = mount({ moderation: true });
    j.ask("Is it secret?");
    expect(j.text()).toContain(QA_JOIN_COPY.sentReview);
    expect(j.rows()).toEqual([]);
    j.tab("Mine");
    expect(j.text()).toContain(QA_JOIN_COPY.status.pending);
  });

  it("named def: name written; Ask anonymously omits it; anonymous def has no switch", () => {
    const a = mount();
    a.openComposer();
    expect(a.text()).toContain(QA_JOIN_COPY.anonymousOn);
    expect(a.q('input[role="switch"]')).toBeNull();
    click(byText(a.host, QA_JOIN_COPY.cancel));
    const j = mount({ anonymous: false }, { name: "Ann" });
    j.ask("Named one");
    j.tick(6000);
    j.openComposer();
    click(j.q('input[role="switch"]'));
    type(j.q(".ob-qa-area"), "Anon one");
    click(byText(j.host, QA_JOIN_COPY.send));
    const envs = j.keys().filter((k) => k.includes(j.client.key)).map((k) => j.doc.getMap(RESPONSES_MAP).get(k) as ResponseEnvelope<{ text: string }>);
    expect(envs.find((e) => e.data.text === "Named one")!.name).toBe("Ann");
    expect(envs.find((e) => e.data.text === "Anon one")!.name).toBeUndefined();
  });

  it("upvote: aria-pressed flips and key written; second tap deletes; own question disabled", () => {
    const j = mount();
    const qid = j.other("someone", "Vote for me");
    j.ask("My own");
    const btn = () => j.q(`.ob-qa-vote[aria-label$="Vote for me"]`)!;
    click(btn());
    expect(btn().getAttribute("aria-pressed")).toBe("true");
    expect(btn().textContent).toContain("1");
    j.tick(VOTE_COALESCE_MS + 10);
    expect(j.keys()).toContain(qaKeys.vote(j.activityId, qid, j.client.key));
    // Written but not yet re-read (debounce): the count must not drop back.
    expect(btn().textContent).toContain("1");
    click(btn());
    j.tick(VOTE_COALESCE_MS + 10);
    expect(j.keys()).not.toContain(qaKeys.vote(j.activityId, qid, j.client.key));
    expect(j.q(`.ob-qa-vote[aria-label$="My own"]`)!.hasAttribute("disabled")).toBe(true);
  });

  it("a vote tapped just before leaving the screen is still sent", () => {
    const j = mount();
    const qid = j.other("someone", "Leaving soon");
    click(j.q(".ob-qa-vote"));
    j.unmount();
    expect(j.keys()).toContain(qaKeys.vote(j.activityId, qid, j.client.key));
  });

  it("double tap inside 300 ms writes nothing", () => {
    const j = mount();
    j.other("someone", "Quick");
    const before = j.keys().length;
    const writes = vi.fn();
    j.doc.on("update", writes);
    click(j.q(".ob-qa-vote"));
    click(j.q(".ob-qa-vote"));
    j.tick(VOTE_COALESCE_MS + 10);
    expect(j.keys().length).toBe(before);
    expect(writes).not.toHaveBeenCalled();
  });

  it("blocked states: limit, duplicate, wait, full, closed", () => {
    const j = mount({ maxPerPerson: 1 });
    j.ask("One");
    // the bar shows the limit text, not the button
    expect(j.text()).toContain("You've reached the limit of 1 questions");
    const d = mount();
    d.ask("Same thing");
    d.openComposer();
    type(d.q(".ob-qa-area"), "same  THING");
    expect(d.text()).toContain("You already asked this.");
    type(d.q(".ob-qa-area"), "Another");
    expect(d.text()).toContain("Wait a moment");
    d.tick(5000);
    expect(byText(d.host, QA_JOIN_COPY.send)!.hasAttribute("disabled")).toBe(false);
    click(byText(d.host, QA_JOIN_COPY.cancel));
    d.act(() => d.engage.close(d.activityId));
    d.tick();
    expect(d.text()).toContain(QA_JOIN_COPY.closed);
  });

  it("Q&A full: limit copy in the bar", () => {
    const j = mount();
    j.act(() => {
      // 60 people x 5 (askers are capped at MAX_RESPONDENTS, so fill per person)
      for (let i = 0; i < 300; i++) qaAsk(j.engage, j.activityId, `p${i % 60}`, `Q ${i}`, undefined, { now: i + 1 });
    });
    j.tick();
    expect(j.text()).toContain("This Q&A is full. You can still upvote.");
  });

  it("results hidden: only own questions under Mine, no vote buttons; banner still shown", () => {
    const j = mount();
    const qid = j.other("someone", "Public one");
    j.act(() => j.engage.setHidden(j.activityId, true));
    j.op({ op: "highlight", questionId: qid });
    expect(j.text()).toContain(QA_JOIN_COPY.hidden);
    expect(j.q(".ob-qa-vote")).toBeNull();
    expect(j.q(".ob-qa-now")!.textContent).toContain("Public one");
  });

  it("results hidden: no own-status announcement or chips; Withdraw on every own question; back when shown", () => {
    const j = mount();
    j.ask("Mine A");
    j.tick(6000);
    j.ask("Mine B");
    const mine = j.keys().filter((k) => k.includes(j.client.key)).map((k) => k.split("|")[2]!);
    j.act(() => j.engage.setHidden(j.activityId, true));
    j.tick();
    const sr = () => j.q('[aria-live="polite"].ob-join-sr')!.textContent;
    const before = sr();
    j.op({ op: "answer", questionId: mine[0] });
    expect(sr()).toBe(before);
    expect(sr()).not.toBe(QA_JOIN_COPY.answeredLive);
    j.tab("Mine");
    expect(j.host.querySelectorAll(".ob-qa-chip")).toHaveLength(2); // only the "You" chips
    const tabs = () => [...j.host.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    expect(tabs()).toEqual(["Questions", "Answered", "Mine (2)"]);
    for (const s of Object.values(QA_JOIN_COPY.status)) expect(j.q('[role="tabpanel"]')!.textContent).not.toContain(s);
    const withdraws = () => [...j.host.querySelectorAll<HTMLElement>(".ob-join-link")].filter((b) => b.textContent === QA_JOIN_COPY.withdraw);
    expect(withdraws()).toHaveLength(2); // answered one too, so the button doesn't tell
    j.act(() => j.engage.setHidden(j.activityId, false));
    j.tick();
    expect(j.text()).toContain(QA_JOIN_COPY.status.answered);
    expect(j.text()).toContain(QA_JOIN_COPY.status.live);
    expect(withdraws()).toHaveLength(1);
    expect(tabs()).toEqual(["Questions (1)", "Answered (1)", "Mine (2)"]);
    expect(sr()).not.toBe(QA_JOIN_COPY.answeredLive); // no late announcement on reveal
    j.op({ op: "answer", questionId: mine[1] });
    expect(sr()).toBe(QA_JOIN_COPY.answeredLive);
  });

  it("results hidden: answering an own question doesn't free the ask limit or the duplicate check", () => {
    const j = mount({ maxPerPerson: 1 });
    j.ask("Only one");
    const mine = j.keys().find((k) => k.includes(j.client.key))!.split("|")[2]!;
    j.act(() => j.engage.setHidden(j.activityId, true));
    j.op({ op: "answer", questionId: mine });
    j.tick(6000);
    expect(j.text()).toContain("You've reached the limit of 1 questions");
    expect(byText(j.host, QA_JOIN_COPY.ask)).toBeFalsy();
    j.act(() => j.engage.setHidden(j.activityId, false));
    j.tick();
    expect(j.text()).not.toContain("You've reached the limit of 1 questions");
  });

  it('"Now answering" banner appears, is announced, and goes away when cleared', () => {
    const j = mount();
    const qid = j.other("someone", "Big question");
    j.op({ op: "highlight", questionId: qid });
    expect(j.q(".ob-qa-now")!.textContent).toContain("Big question");
    expect(j.q('[aria-live="polite"].ob-join-sr')!.textContent).toBe("Now answering: Big question");
    j.op({ op: "clear_highlight" });
    expect(j.q(".ob-qa-now")).toBeNull();
  });

  it("Answered tab and Mine chips: Answered and Not published", () => {
    const j = mount();
    j.ask("Mine A");
    j.tick(6000);
    j.ask("Mine B");
    const mine = j.keys().filter((k) => k.includes(j.client.key)).map((k) => k.split("|")[2]!);
    j.op({ op: "answer", questionId: mine[0] });
    j.op({ op: "hide", questionId: mine[1] });
    j.tab("Answered");
    expect(j.rows()).toHaveLength(1);
    j.tab("Mine");
    expect(j.text()).toContain(QA_JOIN_COPY.status.answered);
    expect(j.text()).toContain(QA_JOIN_COPY.status.hidden);
  });

  it("withdraw: confirm, key deleted, row gone", () => {
    const j = mount();
    j.ask("Take back");
    j.tab("Mine");
    click(byText(j.host, QA_JOIN_COPY.withdraw));
    expect(j.text()).toContain(QA_JOIN_COPY.withdrawConfirm);
    click([...j.host.querySelectorAll<HTMLElement>(".ob-qa-confirm button")].find((b) => b.textContent === QA_JOIN_COPY.withdraw));
    j.tick();
    expect(j.keys().some((k) => k.includes(j.client.key))).toBe(false);
    expect(j.text()).toContain(QA_JOIN_COPY.empty.mine);
  });

  it("sort Top / Recent reorders; order holds within 2 s of the user's own vote", () => {
    const j = mount();
    const a = j.other("p1", "Older", 1000);
    j.other("p2", "Newer", 2000);
    j.act(() => j.engage.responses.set(qaKeys.vote(j.activityId, a, "v1"), { rev: 0, at: 3000, data: { t: "up" } }));
    j.tick(2500);
    expect(j.rows()).toEqual(["Older", "Newer"]);
    click(byText(j.host, "Top"));
    j.tick(2500);
    expect(j.rows()).toEqual(["Newer", "Older"]);
    click(byText(j.host, "Recent"));
    j.tick(2500);
    expect(j.rows()).toEqual(["Older", "Newer"]);
    // My vote on "Newer" plus another one would move it up, but not right under my thumb.
    click(j.q('.ob-qa-vote[aria-label$="Newer"]'));
    const newer = j.keys().find((k) => k.split("|")[1] === "p2")!.split("|")[2]!;
    j.act(() => j.engage.responses.set(qaKeys.vote(j.activityId, newer, "v2"), { rev: 0, at: 3000, data: { t: "up" } }));
    j.tick(300);
    expect(j.rows()).toEqual(["Older", "Newer"]);
    j.tick(2500);
    expect(j.rows()).toEqual(["Newer", "Older"]);
  });

  it("reset: lists empty and the restarted toast when the user had questions", () => {
    const j = mount();
    j.ask("Before reset");
    j.act(() => {
      j.engage.close(j.activityId);
      j.engage.reset(j.activityId);
      j.engage.open(j.activityId, def() as never);
    });
    j.tick();
    expect(j.rows()).toEqual([]);
    expect(j.text()).toContain(QA_JOIN_COPY.restarted);
  });

  it("question text with markup and a URL renders as plain text", () => {
    const j = mount();
    j.other("p1", '<img src=x onerror="alert(1)"> https://evil.example');
    expect(j.host.querySelector("img")).toBeNull();
    expect(j.host.querySelector(".ob-join-main a")).toBeNull(); // the page footer has its own Privacy link
    expect(j.rows()[0]).toContain("<img");
  });

  it("upvotes off: no vote buttons and no sort button", () => {
    const j = mount({ upvotes: false });
    j.other("p1", "No votes here");
    expect(j.q(".ob-qa-vote")).toBeNull();
    expect(byText(j.host, "Top")).toBeNull();
  });

  it("60 questions: 50 rows and Show 50 more", () => {
    const j = mount();
    j.act(() => {
      for (let i = 0; i < 60; i++) qaAsk(j.engage, j.activityId, `p${i}`, `Q ${i}`, undefined, { now: i + 1 });
    });
    j.tick(2500);
    expect(j.rows()).toHaveLength(50);
    click(byText(j.host, QA_JOIN_COPY.showMore));
    expect(j.rows()).toHaveLength(60);
  });

  it("with another activity current: a Q&A button with the count opens the screen; Back returns", () => {
    const offs = [registerKind(testKind), joinKinds.register(testJoin)];
    try {
      const j = mount();
      j.other("p1", "Background question");
      const poll = createShapeId();
      j.act(() => void j.engage.open(poll, { kind: "test", title: "Quick poll" } as never));
      j.tick();
      expect(j.h1()).toBe("Quick poll");
      const btn = j.q(".ob-join-bgbtn")!;
      expect(btn.textContent).toContain("Q&A");
      expect(btn.textContent).toContain("1");
      click(btn);
      expect(j.h1()).toBe("Ask the team");
      expect(j.rows()).toEqual(["Background question"]);
      click(byText(j.host, "Back"));
      expect(j.h1()).toBe("Quick poll");
    } finally {
      offs.forEach((f) => f());
    }
  });

  it("a closed Q&A stays reachable while it has questions; after reset (empty) it is gone", () => {
    const offs = [registerKind(testKind), joinKinds.register(testJoin)];
    try {
      const j = mount();
      j.other("p1", "Background question");
      const poll = createShapeId();
      j.act(() => void j.engage.open(poll, { kind: "test", title: "Quick poll" } as never));
      j.act(() => j.engage.close(j.activityId));
      j.tick();
      expect(j.q(".ob-join-bgbtn")).not.toBeNull();
      j.act(() => j.engage.reset(j.activityId));
      j.tick();
      expect(j.q(".ob-join-bgbtn")).toBeNull();
      // Nothing current: the waiting screen, not the empty Q&A.
      j.act(() => j.engage.setCurrent(null));
      j.tick();
      expect(j.h1()).toBe("You're in");
    } finally {
      offs.forEach((f) => f());
    }
  });

  it("send failure shows an error line in the composer", () => {
    const j = mount();
    j.other("p1", "Someone else's");
    j.openComposer();
    type(j.q(".ob-qa-area"), "Will this fail?");
    // Stopped between the (throttled) check and the write: the first change is read at once,
    // the close right after it waits for the trailing read.
    j.act(() => {
      qaAsk(j.engage, j.activityId, "p2", "Filler", undefined, { now: Date.now() - 1000 });
      j.engage.close(j.activityId);
    });
    click(byText(j.host, QA_JOIN_COPY.send));
    expect(j.text()).toContain(QA_JOIN_COPY.sendFailed);
    // The sheet stays open; typing clears the error.
    type(j.q(".ob-qa-area"), "Again");
    expect(j.text()).not.toContain(QA_JOIN_COPY.sendFailed);
  });
});
