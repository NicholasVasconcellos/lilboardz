import { describe, it, expect } from "vitest";
import { createBoardId } from "@open-board/schema";
import { readIndex, saveBoard } from "./boardIndex";
import type { ThreadView } from "./store";

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
const author = { id: "author01", name: "Nick", color: "#3b5bdb" };
const thread = (id: string, text: string): ThreadView => ({
  id, x: 0, y: 0, anchor: null, resolved: false, author, createdAt: 1,
  comments: [{ id: `comment:${id.slice(7)}`, threadId: id, text, image: null, author, createdAt: 1 }],
});

describe("comment board index", () => {
  it("saves, reads back and drops boards without threads", () => {
    const s = mem();
    const a = createBoardId(), b = createBoardId();
    saveBoard(a, "Alpha", [thread("thread:aaaaaaaa", "hi")], s);
    saveBoard(b, "Beta", [thread("thread:bbbbbbbb", "yo")], s);
    expect(readIndex(s).map((x) => x.name)).toEqual(["Beta", "Alpha"]);
    expect(readIndex(s)[1]!.threads[0]).toMatchObject({ id: "thread:aaaaaaaa", text: "hi", replies: 0 });
    saveBoard(a, "Alpha", [], s);
    expect(readIndex(s).map((x) => x.name)).toEqual(["Beta"]);
  });
  it("ignores tampered data", () => {
    const s = mem();
    s.setItem("open-board:comment-index", JSON.stringify([{ boardId: "../x", threads: [] }, { boardId: createBoardId(), threads: [{ id: "<b>", author: { color: "red" } }] }, 5]));
    const r = readIndex(s);
    expect(r).toHaveLength(1);
    expect(r[0]!.threads).toHaveLength(0);
    s.setItem("open-board:comment-index", "{not json");
    expect(readIndex(s)).toEqual([]);
  });
});
