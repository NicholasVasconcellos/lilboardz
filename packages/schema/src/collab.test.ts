import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CollabDoc, frameOrder, isHiddenPrivate, MAX_CHAT, MAX_REACTIONS, MAX_TIMER_MS, tally, timerRemaining, type Author } from "./collab";

const me: Author = { key: "u1", name: "Ann", color: "#1971c2" };
const bob: Author = { key: "u2", name: "Bob", color: "#e03131" };
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
};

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
