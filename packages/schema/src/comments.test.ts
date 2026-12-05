import { describe, it, expect } from "vitest";
import {
  MAX_COMMENT_ENTRIES, MAX_COMMENT_THREADS, MAX_COMMENT_TIME, createCommentId, createThreadId, loadComments, parseCommentValue, replyTime,
  type CommentParseCache,
} from "./index";

const author = { id: "abcdef12", name: "Nick", color: "#3b5bdb" };

describe("comments schema", () => {
  it("accepts a thread and a comment", () => {
    const tid = createThreadId();
    const t = { id: tid, x: 10, y: 20, anchor: null, resolved: false, author, createdAt: 1 };
    expect(parseCommentValue(tid, t)?.kind).toBe("thread");
    const cid = createCommentId();
    const c = { id: cid, threadId: tid, text: "hi @Nick", image: null, author, createdAt: 2 };
    expect(parseCommentValue(cid, c)?.kind).toBe("comment");
  });
  it("rejects mismatched keys, empty comments, svg images and junk", () => {
    const tid = createThreadId();
    const cid = createCommentId();
    const c = { id: cid, threadId: tid, text: "x", image: null, author, createdAt: 2 };
    expect(parseCommentValue(createCommentId(), c)).toBeNull();
    expect(parseCommentValue(cid, { ...c, text: "  " })).toBeNull();
    expect(parseCommentValue(cid, { ...c, image: "data:image/svg+xml;base64,PHN2Zz4=" })).toBeNull();
    expect(parseCommentValue(cid, { ...c, text: "", image: "data:image/png;base64,iVBORw0KGgo=" })?.kind).toBe("comment");
    expect(parseCommentValue(tid, { id: tid })).toBeNull();
    expect(parseCommentValue("shape:abcdefgh", c)).toBeNull();
  });
});

const thread = (id: string, createdAt = 1) => ({ id, x: 0, y: 0, anchor: null, resolved: false, author, createdAt });
const entry = (id: string, threadId: string, text = "x", createdAt = 2) => ({ id, threadId, text, image: null, author, createdAt });

describe("loadComments", () => {
  it("loads threads before messages, so a flood of messages can't push threads out", () => {
    const m = new Map<string, unknown>();
    const tid = "thread:zzzzzzzz";
    m.set(tid, thread(tid));
    m.set("comment:zzzzzzzz", entry("comment:zzzzzzzz", tid));
    // Over the cap of messages for threads that don't exist ("comment:" sorts before "thread:").
    for (let i = 0; i < MAX_COMMENT_ENTRIES + 10; i++) {
      const id = `comment:a${String(i).padStart(7, "0")}`;
      m.set(id, entry(id, "thread:missing01"));
    }
    const out = loadComments(m);
    expect(out.map((t) => t.id)).toEqual([tid]);
    expect(out[0]!.comments).toHaveLength(1);
  });
  it("caps threads and messages separately", () => {
    const m = new Map<string, unknown>();
    for (let i = 0; i < MAX_COMMENT_THREADS + 5; i++) {
      const t = `thread:t${String(i).padStart(7, "0")}`;
      m.set(t, thread(t));
      const c = `comment:c${String(i).padStart(7, "0")}`;
      m.set(c, entry(c, t));
    }
    expect(loadComments(m)).toHaveLength(MAX_COMMENT_THREADS);
  });
  it("parses only values that changed when given a cache", () => {
    const m = new Map<string, unknown>();
    const tid = createThreadId();
    const cid = createCommentId();
    m.set(tid, thread(tid));
    m.set(cid, entry(cid, tid, "one"));
    const cache: CommentParseCache = new Map();
    loadComments(m, cache);
    const before = cache.get(tid);
    m.set(cid, entry(cid, tid, "two"));
    const out = loadComments(m, cache);
    expect(cache.get(tid)).toBe(before);
    expect(out[0]!.comments[0]!.text).toBe("two");
    m.delete(cid);
    expect(loadComments(m, cache)).toHaveLength(0);
    expect(cache.has(cid)).toBe(false);
  });
});

describe("replyTime", () => {
  it("is later than the thread, but never past the max time", () => {
    expect(replyTime({ createdAt: 5, comments: [{ createdAt: 9 }] }, 3)).toBe(10);
    expect(replyTime({ createdAt: 5, comments: [] }, 100)).toBe(100);
    const t = { createdAt: MAX_COMMENT_TIME, comments: [{ createdAt: MAX_COMMENT_TIME }] };
    const at = replyTime(t, 1000);
    expect(at).toBe(MAX_COMMENT_TIME);
    const cid = createCommentId();
    expect(parseCommentValue(cid, entry(cid, createThreadId(), "late", at))).not.toBeNull();
  });
});

describe("comment anchors", () => {
  it("accept shape ids longer than 64 characters", () => {
    const tid = createThreadId();
    const anchor = { id: "shape:" + "a".repeat(100), nx: 0, ny: 0 };
    expect(parseCommentValue(tid, { ...thread(tid), anchor })).not.toBeNull();
    expect(parseCommentValue(tid, { ...thread(tid), anchor: { ...anchor, id: "shape:" + "a".repeat(300) } })).toBeNull();
  });
});
