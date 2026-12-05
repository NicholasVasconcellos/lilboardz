import { describe, it, expect } from "vitest";
import * as Y from "yjs";
import { COMMENTS_MAP } from "@open-board/schema";
import { CommentStore, splitMentions } from "./store";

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
});
