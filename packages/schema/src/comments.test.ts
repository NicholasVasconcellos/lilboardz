import { describe, it, expect } from "vitest";
import { createCommentId, createThreadId, parseCommentValue } from "./index";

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
