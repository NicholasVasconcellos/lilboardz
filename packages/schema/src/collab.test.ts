import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  cleanText, CollabDoc, frameOrder, isHiddenPrivate, MAX_CHAT, MAX_POLL_MS, MAX_POLL_OPTION, MAX_POLL_OPTIONS, MAX_POLL_QUESTION, MAX_REACTIONS, MAX_TIMER_MS,
  MIN_POLL_MS, pollOpen, tally, timerRemaining, TIMER_SKEW_MS, type Author,
} from "./collab";

const me: Author = { key: "u1", name: "Ann", color: "#1971c2" };
const bob: Author = { key: "u2", name: "Bob", color: "#e03131" };
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
};

describe("cleanText", () => {
  it("strips control chars, bidi overrides/isolates and bidi marks (LRM, RLM, ALM)", () => {
    expect(cleanText(" \u200eA\u200fn\u061cn\u202e\u2066\u0007 ", 10)).toBe("Ann");
    expect(cleanText("héllo wörld", 5)).toBe("héllo");
  });
});

describe("frameOrder", () => {
  it("reads rows left to right, top to bottom", () => {
    const f = (id: string, x: number, y: number) => ({ id, x, y, w: 100, h: 100 });
    expect(frameOrder([f("d", 150, 200), f("b", 150, 10), f("a", 0, 0), f("c", 0, 210)])).toEqual(["a", "b", "c", "d"]);
  });
});

describe("timer", () => {
  it("starts, pauses, resumes, adds time and stops", () => {
    const c = new CollabDoc(new Y.Doc());
    const t = c.startTimer(60_000, me, 1000);
    expect(timerRemaining(t, 31_000)).toBe(30_000);
    const p = c.pauseTimer(31_000)!;
    expect(p.endsAt).toBeNull();
    expect(timerRemaining(p, 99_999)).toBe(30_000);
    const r = c.resumeTimer(50_000)!;
    expect(r.endsAt).toBe(80_000);
    expect(timerRemaining(c.addTime(60_000, 50_000)!, 50_000)).toBe(90_000);
    c.stopTimer();
    expect(c.timer()).toBeNull();
  });
  it("ignores malformed remote timers", () => {
    const d = new Y.Doc();
    d.getMap("collab").set("timer", { id: "x", durationMs: -5 });
    expect(new CollabDoc(d).timer()).toBeNull();
  });
  it("ignores a running timer that ends further out than the max duration", () => {
    const d = new Y.Doc();
    const now = 1_000_000;
    const t = { id: "t1", durationMs: 60_000, endsAt: 8e15, remainingMs: null, by: me };
    d.getMap("collab").set("timer", t);
    expect(new CollabDoc(d).timer(now)).toBeNull();
    d.getMap("collab").set("timer", { ...t, endsAt: now + MAX_TIMER_MS });
    expect(new CollabDoc(d).timer(now)?.endsAt).toBe(now + MAX_TIMER_MS);
  });
});

describe("shape ids", () => {
  it("votes and presentations accept any id the record schema accepts, up to a sane length", () => {
    const c = new CollabDoc(new Y.Doc());
    const long = "shape:" + "a".repeat(100);
    c.startVote("v", 3, me);
    c.setBallot(me.key, [long]);
    expect(c.ballot(me.key)).toEqual([long]);
    expect(c.startPresentation(me, long).frameId).toBe(long);
    expect(() => c.setBallot(me.key, ["shape:" + "a".repeat(400)])).toThrow(/bad shape id/);
    expect(() => c.showSlide("shape:" + "a".repeat(400))).toThrow();
  });
});

describe("voting", () => {
  it("tallies ballots from several peers", () => {
    const a = new Y.Doc(), b = new Y.Doc();
    const ca = new CollabDoc(a), cb = new CollabDoc(b);
    ca.startVote("Best idea", 2, me);
    sync(a, b);
    ca.setBallot(me.key, ["shape:aaaaaa", "shape:bbbbbb"]);
    cb.setBallot(bob.key, ["shape:aaaaaa"]);
    sync(a, b);
    expect(ca.results()).toEqual({ voters: 2, rows: [{ shapeId: "shape:aaaaaa", votes: 2 }, { shapeId: "shape:bbbbbb", votes: 1 }] });
    expect(() => cb.setBallot(bob.key, ["shape:aaaaaa", "shape:aaaaaa", "shape:cccccc"])).toThrow(/2 votes/);
    ca.closeVote();
    expect(() => ca.setBallot(me.key, [])).toThrow(/no open vote/);
  });
  it("a new vote clears old ballots", () => {
    const c = new CollabDoc(new Y.Doc());
    c.startVote("one", 3, me);
    c.setBallot(me.key, ["shape:aaaaaa"]);
    c.startVote("two", 3, me);
    expect(c.ballots.size).toBe(0);
    expect(c.results().voters).toBe(0);
  });
  it("tally drops deleted shapes", () => {
    expect(tally([["shape:aaaaaa", "shape:gone00"]], (id) => id !== "shape:gone00")).toEqual([{ shapeId: "shape:aaaaaa", votes: 1 }]);
  });
});

describe("presentation", () => {
  it("starts, moves slides, stops", () => {
    const c = new CollabDoc(new Y.Doc());
    expect(c.showSlide("shape:aaaaaa")).toBe(false);
    c.startPresentation(me, null);
    expect(c.showSlide("shape:aaaaaa")).toBe(true);
    expect(c.presentation()?.frameId).toBe("shape:aaaaaa");
    c.stopPresentation();
    expect(c.presentation()).toBeNull();
  });
});

describe("chat and reactions", () => {
  it("cleans text and caps history", () => {
    const c = new CollabDoc(new Y.Doc());
    expect(c.sendMessage("  hi‮ there  ", me).text).toBe("hi there");
    expect(() => c.sendMessage("   ", me)).toThrow();
    for (let i = 0; i < MAX_CHAT + 10; i++) c.sendMessage(`m${i}`, me);
    expect(c.chat.length).toBe(MAX_CHAT);
    expect(c.messages().at(-1)?.text).toBe(`m${MAX_CHAT + 9}`);
  });
  it("only allows known emojis and reports new reactions", () => {
    const c = new CollabDoc(new Y.Doc());
    const seen: string[] = [];
    c.onReaction((r) => seen.push(r.emoji));
    c.react("🎉", me);
    expect(() => c.react("<script>", me)).toThrow();
    c.reactions.push([{ id: "bad", emoji: "💩", by: me, at: 1 }]);
    for (let i = 0; i < MAX_REACTIONS + 5; i++) c.react("👍", me);
    expect(seen[0]).toBe("🎉");
    expect(seen).not.toContain("💩");
    expect(c.reactions.length).toBe(MAX_REACTIONS);
  });
});

describe("private mode and note", () => {
  it("hides others' tagged shapes until reveal", () => {
    const c = new CollabDoc(new Y.Doc());
    const m = c.startPrivateMode(me);
    expect(c.startPrivateMode(bob).id).toBe(m.id);
    const meta = { private: { session: m.id, key: bob.key } };
    expect(isHiddenPrivate(meta, c.privateMode(), me.key)).toBe(true);
    expect(isHiddenPrivate(meta, c.privateMode(), bob.key)).toBe(false);
    expect(isHiddenPrivate({}, c.privateMode(), me.key)).toBe(false);
    c.revealPrivate();
    expect(isHiddenPrivate(meta, c.privateMode(), me.key)).toBe(false);
  });
  it("keeps one shared note, multi-line", () => {
    const c = new CollabDoc(new Y.Doc());
    c.setNote("a\nb\u202e", me);
    expect(c.note()?.text).toBe("a\nb");
    expect(c.state().note?.by.key).toBe(me.key);
  });
});

describe("polls", () => {
  it("starts, takes one choice per person from several peers, and counts", () => {
    const a = new Y.Doc(), b = new Y.Doc();
    const ca = new CollabDoc(a), cb = new CollabDoc(b);
    const p = ca.startPoll("Lunch?", ["Pizza", "Salad", "Tacos"], 5 * 60_000, me, 1000);
    expect(p).toMatchObject({ question: "Lunch?", options: ["Pizza", "Salad", "Tacos"], endsAt: 1000 + 5 * 60_000, closedAt: null });
    sync(a, b);
    expect(cb.poll(2000)?.id).toBe(p.id);
    ca.setPollBallot(me.key, 2, 2000);
    cb.setPollBallot(bob.key, 2, 2000);
    cb.setPollBallot(bob.key, 0, 2000); // change of mind replaces
    sync(a, b);
    expect(ca.pollResults()).toEqual({ voters: 2, counts: [1, 0, 1] });
    expect(cb.pollBallot(bob.key)).toBe(0);
    cb.setPollBallot(bob.key, null, 2000); // withdraw
    sync(a, b);
    expect(ca.pollResults()).toEqual({ voters: 1, counts: [0, 0, 1] });
    expect(ca.state(2000).poll?.id).toBe(p.id);
  });
  it("a new poll clears the old poll's ballots but not dot-vote ballots", () => {
    const c = new CollabDoc(new Y.Doc());
    const old = c.startPoll("Q1", ["a", "b"], 60_000, me, 0);
    c.setPollBallot(me.key, 1, 10);
    const v = c.startVote("Dots", 2, me);
    c.setBallot(me.key, ["shape:abcdef"]);
    c.startPoll("Q2", ["c", "d"], 60_000, me, 20);
    expect([...c.ballots.keys()].some((k) => k.startsWith(`${old.id}|`))).toBe(false);
    expect(c.pollResults(), "fresh poll").toEqual({ voters: 0, counts: [0, 0] });
    expect(c.ballots.get(`${v.id}|${me.key}`)).toEqual(["shape:abcdef"]);
    c.clearPoll();
    expect(c.poll()).toBeNull();
    expect(c.vote()?.id).toBe(v.id);
  });
  it("ends by itself at endsAt, or early on close; results stay until cleared", () => {
    const c = new CollabDoc(new Y.Doc());
    const p = c.startPoll("Q", ["a", "b"], 60_000, me, 0);
    expect(pollOpen(p, 59_999)).toBe(true);
    expect(pollOpen(p, 60_000)).toBe(false);
    c.setPollBallot(me.key, 0, 30_000);
    expect(() => c.setPollBallot(bob.key, 1, 60_000)).toThrow(/no open poll/);
    expect(c.poll(120_000)?.id).toBe(p.id);
    const p2 = c.startPoll("Q2", ["a", "b"], 60_000, me, 0);
    const closed = c.closePoll(10_000)!;
    expect(closed.closedAt).toBe(10_000);
    expect(pollOpen(closed, 10_001)).toBe(false);
    expect(c.closePoll(20_000)!.closedAt).toBe(10_000); // closing twice keeps the first close
    expect(() => c.setPollBallot(me.key, 0, 10_001)).toThrow(/no open poll/);
    expect(c.poll()?.id).toBe(p2.id);
    c.clearPoll();
    expect(c.ballots.size).toBe(0);
  });
  it("clamps the duration and ignores polls that end too far out", () => {
    const c = new CollabDoc(new Y.Doc());
    expect(c.startPoll("Q", ["a", "b"], 5, me, 0).endsAt).toBe(MIN_POLL_MS);
    expect(c.startPoll("Q", ["a", "b"], 1e15, me, 0).endsAt).toBe(MAX_POLL_MS);
    const d = new Y.Doc();
    const now = 1_000_000;
    const good = new CollabDoc(new Y.Doc()).startPoll("Q", ["a", "b"], 60_000, me, now);
    d.getMap("collab").set("poll", { ...good, endsAt: now + MAX_POLL_MS + TIMER_SKEW_MS + 1 });
    expect(new CollabDoc(d).poll(now)).toBeNull();
    d.getMap("collab").set("poll", { ...good, endsAt: now + MAX_POLL_MS });
    expect(new CollabDoc(d).poll(now)).not.toBeNull();
  });
  it("rejects malformed remote polls and out-of-range ballots", () => {
    const d = new Y.Doc();
    const c = new CollabDoc(d);
    const m = d.getMap("collab");
    const good = new CollabDoc(new Y.Doc()).startPoll("Q", ["a", "b"], 60_000, me, Date.now());
    for (const bad of [
      { ...good, options: ["only one"] },
      { ...good, options: Array.from({ length: MAX_POLL_OPTIONS + 1 }, (_, i) => `o${i}`) },
      { ...good, options: ["a", ""] },
      { ...good, options: ["a", "x".repeat(MAX_POLL_OPTION + 1)] },
      { ...good, question: "" },
      { ...good, question: "q".repeat(MAX_POLL_QUESTION + 1) },
      { ...good, id: "<bad id>" },
      { ...good, closedAt: "soon" },
      "poll",
    ]) {
      m.set("poll", bad);
      expect(c.poll()).toBeNull();
    }
    m.set("poll", good);
    for (const [i, v] of [-1, 2, 1.5, "1", [0], null].entries()) c.ballots.set(`${good.id}|peer${i}`, v);
    c.ballots.set(`${good.id}|ok`, 1);
    c.ballots.set(`${good.id}|bad key!`, 0);
    expect(c.pollResults()).toEqual({ voters: 1, counts: [0, 1] });
    expect(c.pollBallot("peer1")).toBeNull();
    expect(() => c.setPollBallot(me.key, 2)).toThrow(/option/);
    expect(() => c.setPollBallot(me.key, 0.5)).toThrow(/option/);
    expect(() => c.setPollBallot("bad key!", 0)).toThrow(/voter key/);
  });
  it("cleans and caps text, drops empty options, needs two options and a question", () => {
    const c = new CollabDoc(new Y.Doc());
    const p = c.startPoll("  Which\u202e one?  ", ["  A\u0007 ", "", "   ", "x".repeat(200), ...Array.from({ length: 10 }, (_, i) => `o${i}`)], 60_000, me, 0);
    expect(p.question).toBe("Which one?");
    expect(p.options).toHaveLength(MAX_POLL_OPTIONS);
    expect(p.options[0]).toBe("A");
    expect([...p.options[1]!]).toHaveLength(MAX_POLL_OPTION);
    expect(() => c.startPoll("Q", ["only", "  "], 60_000, me)).toThrow(/at least 2/);
    expect(() => c.startPoll("  ", ["a", "b"], 60_000, me)).toThrow(/question/);
    expect(c.poll()?.id).toBe(p.id);
  });
});

describe("engage link", () => {
  it("set, read, clear; malformed reads as null; state includes it", async () => {
    const { CollabDoc } = await import("./collab");
    const c = new CollabDoc(new Y.Doc());
    expect(c.engage()).toBeNull();
    const link = { engageId: "AbCdEfGhIjKlMnOpQrStUv", sessionId: "s1", by: { key: "u1", name: "A", color: "#112233" }, startedAt: 5 };
    c.setEngage(link);
    expect(c.engage()).toEqual(link);
    expect(c.state().engage).toEqual(link);
    c.map.set("engage", { ...link, engageId: "x" });
    expect(c.engage()).toBeNull();
    c.setEngage(link);
    c.clearEngage();
    expect(c.engage()).toBeNull();
    expect(() => c.setEngage({ ...link, sessionId: "a|b" })).toThrow();
  });
});
