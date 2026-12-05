import { describe, expect, it } from "vitest";
import {
  MAX_LIBRARY_BOARDS, createSpace, deleteSpace, emptyLibrary, moveBoard, parseLibrary, queryBoards,
  removeBoard, renameBoard, renameSpace, starBoard, touchBoard,
} from "./index";

const lib3 = () => {
  let l = emptyLibrary();
  l = touchBoard(l, "aaa", { name: "Zeta plan", now: 1 });
  l = touchBoard(l, "bbb", { name: "alpha ideas", now: 2 });
  l = touchBoard(l, "ccc", { now: 3 });
  return l;
};

describe("board library", () => {
  it("touch adds once, updates openedAt and name", () => {
    let l = lib3();
    expect(l.boards.map((b) => b.id)).toEqual(["ccc", "bbb", "aaa"]);
    l = touchBoard(l, "aaa", { now: 10 });
    expect(l.boards).toHaveLength(3);
    expect(queryBoards(l)[0]).toMatchObject({ id: "aaa", name: "Zeta plan", openedAt: 10, createdAt: 1 });
    l = touchBoard(l, "aaa", { name: "  New‮ name ", now: 11 });
    expect(queryBoards(l)[0]?.name).toBe("New name");
    expect(touchBoard(l, "../bad")).toBe(l);
  });

  it("caches the board icon; touch:false keeps the order", () => {
    let l = touchBoard(lib3(), "aaa", { icon: "🚀", touch: false, now: 50 });
    expect(l.boards.find((b) => b.id === "aaa")).toMatchObject({ icon: "rocket", openedAt: 1 });
    l = touchBoard(l, "aaa", { icon: "bulb" });
    expect(l.boards.find((b) => b.id === "aaa")?.icon).toBe("bulb");
    l = touchBoard(l, "aaa", { icon: "<img>" });
    expect(l.boards.find((b) => b.id === "aaa")?.icon).toBe("");
    expect(touchBoard(l, "aaa", { name: "Zeta plan", touch: false })).toBe(l);
  });

  it("star, rename, remove", () => {
    let l = starBoard(lib3(), "bbb", true);
    expect(queryBoards(l, { view: "starred" }).map((b) => b.id)).toEqual(["bbb"]);
    l = renameBoard(l, "ccc", "Middle");
    expect(queryBoards(l, { view: "all" }).map((b) => b.name)).toEqual(["alpha ideas", "Middle", "Zeta plan"]);
    l = removeBoard(l, "bbb");
    expect(queryBoards(l, { view: "starred" })).toEqual([]);
    expect(renameBoard(l, "nope", "x")).toBe(l);
  });

  it("search matches names, untitled included", () => {
    const l = lib3();
    expect(queryBoards(l, { text: "PLAN" }).map((b) => b.id)).toEqual(["aaa"]);
    expect(queryBoards(l, { text: "untitled" }).map((b) => b.id)).toEqual(["ccc"]);
  });

  it("spaces group boards; deleting a space keeps its boards", () => {
    const { library, space } = createSpace(lib3(), "Work", { id: "space:abcdef", now: 5 });
    expect(space?.name).toBe("Work");
    let l = moveBoard(library, "aaa", "space:abcdef");
    l = moveBoard(l, "bbb", "space:missing");
    expect(queryBoards(l, { spaceId: "space:abcdef" }).map((b) => b.id)).toEqual(["aaa"]);
    expect(queryBoards(l, { spaceId: null }).map((b) => b.id)).toEqual(["ccc", "bbb"]);
    l = renameSpace(l, "space:abcdef", "Job");
    expect(l.spaces[0]?.name).toBe("Job");
    expect(renameSpace(l, "space:abcdef", "   ")).toBe(l);
    l = deleteSpace(l, "space:abcdef");
    expect(l.spaces).toEqual([]);
    expect(l.boards.every((b) => b.spaceId === null)).toBe(true);
    expect(createSpace(l, "  ").space).toBeNull();
  });

  it("parse drops bad entries and dangling spaces", () => {
    const l = parseLibrary({
      boards: [
        { id: "aaa", name: "ok", starred: true, spaceId: "space:gone123", createdAt: 1, openedAt: 2 },
        { id: "aaa", name: "dupe", starred: false, spaceId: null, createdAt: 1, openedAt: 2 },
        { id: "bbb", name: "old", icon: "🚀", starred: false, spaceId: null, createdAt: 1, openedAt: 3 },
        { id: "ccc", name: "new", icon: "<img>", starred: false, spaceId: null, createdAt: 1, openedAt: 4 },
        { id: "<script>", name: "x", starred: false, spaceId: null, createdAt: 1, openedAt: 2 },
        "junk",
      ],
      spaces: [{ id: "bad", name: "x", createdAt: 1 }],
    });
    expect(l.boards).toEqual([
      { id: "aaa", name: "ok", icon: "", starred: true, spaceId: null, createdAt: 1, openedAt: 2 },
      { id: "bbb", name: "old", icon: "rocket", starred: false, spaceId: null, createdAt: 1, openedAt: 3 },
      { id: "ccc", name: "new", icon: "", starred: false, spaceId: null, createdAt: 1, openedAt: 4 },
    ]);
    expect(l.spaces).toEqual([]);
    expect(parseLibrary("nope")).toEqual(emptyLibrary());
  });

  it("caps the list, forgetting the oldest unstarred board", () => {
    let l = emptyLibrary();
    for (let i = 0; i < MAX_LIBRARY_BOARDS; i++) l = touchBoard(l, `b${i}`, { now: i + 1 });
    l = starBoard(l, "b0", true);
    l = touchBoard(l, "new", { now: 1e9 });
    expect(l.boards).toHaveLength(MAX_LIBRARY_BOARDS);
    expect(l.boards.some((b) => b.id === "b0")).toBe(true);
    expect(l.boards.some((b) => b.id === "b1")).toBe(false);
  });
});
