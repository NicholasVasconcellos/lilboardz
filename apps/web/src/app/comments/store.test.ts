import { describe, it, expect } from "vitest";
import * as Y from "yjs";
import { COMMENTS_MAP } from "@open-board/schema";
import { CommentStore, MAX_MENTION_NAMES, replyTime, splitMentions } from "./store";

const me = { id: "author01", name: "Nick", color: "#3b5bdb" };
const you = { id: "author02", name: "Brave Otter", color: "#e03131" };

function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on("update", (u: Uint8Array) => Y.applyUpdate(b, u));
  b.on("update", (u: Uint8Array) => Y.applyUpdate(a, u));
  return [new CommentStore(a), new CommentStore(b)] as const;
}

describe("CommentStore", () => {
  it("creates threads, replies, resolves and syncs", () => {
    const [a, b] = pair();
    const id = a.createThread({ x: 1, y: 2, anchor: null }, me, " hello ")!;
    b.reply(id, you, "hi @Nick");
    expect(a.getThread(id)?.comments.map((c) => c.text)).toEqual(["hello", "hi @Nick"]);
    a.setResolved(id, true);
    expect(b.getThread(id)?.resolved).toBe(true);
  });
  it("refuses empty comments", () => {
    const [a] = pair();
    expect(a.createThread({ x: 0, y: 0, anchor: null }, me, "   ")).toBeNull();
  });
  it("deleting the first comment deletes the thread and its replies", () => {
    const [a, b] = pair();
    const id = a.createThread({ x: 0, y: 0, anchor: null }, me, "one")!;
    const r = b.reply(id, you, "two")!;
    b.deleteComment(r);
    expect(a.getThread(id)?.comments).toHaveLength(1);
    b.reply(id, you, "three");
    a.deleteComment(a.getThread(id)!.comments[0]!.id);
    expect(a.getThreads()).toHaveLength(0);
    expect(b.map.size).toBe(0);
  });
  it("ignores malformed remote values", () => {
    const doc = new Y.Doc();
    const s = new CommentStore(doc);
    doc.getMap(COMMENTS_MAP).set("thread:abcdefgh", { id: "thread:abcdefgh", x: "nope" });
    doc.getMap(COMMENTS_MAP).set("comment:abcdefgh", { id: "comment:abcdefgh", threadId: "thread:zzzzzzzz", text: "<img src=x>", image: null, author: me, createdAt: 1 });
    expect(s.getThreads()).toHaveLength(0);
  });
  it("authors move their own pins; moves sync", () => {
    const [a, b] = pair();
    const id = a.createThread({ x: 1, y: 2, anchor: null }, me, "x")!;
    expect(a.move(id, me.id, { x: 10, y: 20, anchor: null })).toBe(true);
    expect(b.getThread(id)).toMatchObject({ x: 10, y: 20, anchor: null });
    // No change: nothing written.
    expect(a.move(id, me.id, { x: 10, y: 20, anchor: null })).toBe(false);
  });
  it("others can't move a pin", () => {
    const [a, b] = pair();
    const id = a.createThread({ x: 1, y: 2, anchor: null }, me, "x")!;
    const before = JSON.stringify(a.map.toJSON());
    expect(b.move(id, you.id, { x: 10, y: 20, anchor: null })).toBe(false);
    expect(JSON.stringify(a.map.toJSON())).toBe(before);
  });
  it("move sets and clears the shape anchor", () => {
    const [a, b] = pair();
    const id = a.createThread({ x: 1, y: 2, anchor: null }, me, "x")!;
    const anchor = { id: "shape:abcdefgh", nx: 0.25, ny: 1 };
    expect(a.move(id, me.id, { x: 5, y: 6, anchor })).toBe(true);
    expect(b.getThread(id)?.anchor).toEqual(anchor);
    expect(a.move(id, me.id, { x: 5, y: 6, anchor: null })).toBe(true);
    expect(b.getThread(id)?.anchor).toBeNull();
  });
  it("move rejects invalid positions and unknown threads", () => {
    const [a] = pair();
    const id = a.createThread({ x: 1, y: 2, anchor: null }, me, "x")!;
    expect(a.move(id, me.id, { x: 1e9, y: 0, anchor: null })).toBe(false);
    expect(a.move(id, me.id, { x: 0, y: 0, anchor: { id: "nope", nx: 0, ny: 0 } })).toBe(false);
    expect(a.getThread(id)).toMatchObject({ x: 1, y: 2, anchor: null });
    expect(a.move("thread:missing1", me.id, { x: 0, y: 0, anchor: null })).toBe(false);
  });
  it("move keeps resolved, author, createdAt and replies", () => {
    const [a, b] = pair();
    const id = a.createThread({ x: 1, y: 2, anchor: null }, me, "x")!;
    b.reply(id, you, "y");
    a.setResolved(id, true);
    const before = a.getThread(id)!;
    expect(a.move(id, me.id, { x: 3, y: 4, anchor: null })).toBe(true);
    const after = b.getThread(id)!;
    expect(after).toMatchObject({ resolved: true, author: me, createdAt: before.createdAt, x: 3, y: 4 });
    expect(after.comments.map((c) => c.text)).toEqual(["x", "y"]);
  });
  it("moves stay off the shape undo stack", () => {
    const doc = new Y.Doc();
    const s = new CommentStore(doc);
    const id = s.createThread({ x: 0, y: 0, anchor: null }, me, "x")!;
    const um = new Y.UndoManager([doc.getMap("records"), doc.getMap(COMMENTS_MAP)], { trackedOrigins: new Set([null]) });
    expect(s.move(id, me.id, { x: 9, y: 9, anchor: null })).toBe(true);
    expect(um.canUndo()).toBe(false);
  });
  it("comments stay off the shape undo stack", () => {
    const doc = new Y.Doc();
    const um = new Y.UndoManager([doc.getMap("records")]);
    new CommentStore(doc).createThread({ x: 0, y: 0, anchor: null }, me, "x");
    expect(um.canUndo()).toBe(false);
  });
});

describe("reply order", () => {
  it("replies sort after the opening comment even in the same millisecond", () => {
    const real = Date.now;
    Date.now = () => 1000;
    try {
      for (let i = 0; i < 50; i++) {
        const [a, b] = pair();
        const id = a.createThread({ x: 0, y: 0, anchor: null }, me, "one")!;
        b.reply(id, you, "two");
        b.reply(id, you, "three");
        expect(a.getThread(id)!.comments.map((c) => c.text)).toEqual(["one", "two", "three"]);
      }
    } finally {
      Date.now = real;
    }
  });
});

describe("splitMentions", () => {
  it("finds the longest known name after @", () => {
    expect(splitMentions("hey @Brave Otter and @nick!", ["Nick", "Brave", "Brave Otter"])).toEqual([
      { text: "hey ", mention: false },
      { text: "@Brave Otter", mention: true },
      { text: " and ", mention: false },
      { text: "@nick", mention: true },
      { text: "!", mention: false },
    ]);
    expect(splitMentions("mail@Nick", ["Nick"])).toEqual([{ text: "mail@Nick", mention: false }]);
  });
  it("stays fast on hostile input (long text, many and long names)", () => {
    const text = "@".repeat(4000) + " @" + "a".repeat(4000);
    const names = Array.from({ length: 5000 }, (_, i) => "a".repeat(60) + i);
    names.push("a".repeat(100_000));
    const t0 = performance.now();
    const parts = splitMentions(text, names);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });
  it("only looks at the first names given", () => {
    const names = [...Array.from({ length: MAX_MENTION_NAMES }, (_, i) => `n${i}`), "late"];
    expect(splitMentions("@late", names)).toEqual([{ text: "@late", mention: false }]);
    expect(splitMentions("@n0 hi", names)[0]).toEqual({ text: "@n0", mention: true });
  });
});

describe("CommentStore caps and cache", () => {
  it("a flood of remote messages doesn't hide real threads", () => {
    const doc = new Y.Doc();
    const s = new CommentStore(doc);
    const id = s.createThread({ x: 0, y: 0, anchor: null }, me, "real")!;
    const m = doc.getMap(COMMENTS_MAP);
    doc.transact(() => {
      for (let i = 0; i < 5100; i++) {
        const k = `comment:a${String(i).padStart(7, "0")}`;
        m.set(k, { id: k, threadId: "thread:nothere1", text: "spam", image: null, author: you, createdAt: 1 });
      }
    });
    expect(s.getThreads().map((t) => t.id)).toEqual([id]);
  });
  it("replies still work on a thread dated at the schema's max time", () => {
    const t = { createdAt: 1e14, comments: [{ createdAt: 1e14 }] };
    expect(replyTime(t)).toBe(1e14);
  });
});
