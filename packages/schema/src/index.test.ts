import { describe, it, expect } from "vitest";
import { parseRecord, createShapeId, createBoardId, isEmojiText, gifMediaUrl } from "./index";

describe("schema", () => {
  it("accepts a valid sticky", () => {
    const r = parseRecord({
      id: createShapeId(), type: "sticky", parentId: "page:main", index: "a1",
      x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hi" },
    });
    expect(r).not.toBeNull();
  });
  it("rejects junk", () => {
    expect(parseRecord({ id: "shape:x", type: "sticky" })).toBeNull();
  });
  it("board ids are long", () => {
    expect(createBoardId()).toHaveLength(22);
  });
});

describe("randomId", () => {
  it("uses only the id alphabet and the requested length", () => {
    for (let i = 0; i < 200; i++) expect(createBoardId()).toMatch(/^[A-Za-z0-9]{22}$/);
  });
});

import { BOARD_ICONS, MAX_BOARD_NAME, parseBoardIcon, parseBoardName } from "./index";
describe("board meta", () => {
  it("accepts only listed icons", () => {
    expect(parseBoardIcon(BOARD_ICONS[0])).toBe(BOARD_ICONS[0]);
    expect(parseBoardIcon("<img>")).toBe("");
    expect(parseBoardIcon(42)).toBe("");
  });
  it("caps names", () => {
    expect(parseBoardName("x".repeat(MAX_BOARD_NAME + 5))).toHaveLength(MAX_BOARD_NAME);
    expect(parseBoardName(null)).toBe("");
  });
});

describe("emoji and gif shapes", () => {
  const base = { type: "emoji", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {} };
  const emoji = (e: string, sticker = false) => parseRecord({ ...base, id: createShapeId(), props: { w: 96, h: 96, emoji: e, sticker } });
  it("accepts single emoji, skin tones, ZWJ, flags and keycaps", () => {
    for (const e of ["😀", "👋🏽", "👩‍💻", "🇧🇷", "1️⃣", "❤️", "🏳️‍🌈"]) expect(emoji(e), e).not.toBeNull();
    expect(emoji("🎉", true)).not.toBeNull();
  });
  it("rejects text and markup", () => {
    for (const e of ["", "hi", "<img>", "😀 hi", "123", "#", "javascript:"]) expect(emoji(e), e).toBeNull();
    expect(isEmojiText("😀".repeat(20))).toBe(false);
  });
  it("gif stores an id, never a URL", () => {
    const gif = (gifId: string) => parseRecord({ ...base, type: "gif", id: createShapeId(), props: { w: 240, h: 180, provider: "giphy", gifId, alt: "cat" } });
    expect(gif("3o7TKSjRrfIPjeiVyM")).not.toBeNull();
    for (const bad of ["https://evil.example/x.gif", "../x", "a/b", "abc"]) expect(gif(bad), bad).toBeNull();
    expect(gifMediaUrl("3o7TKSjRrfIPjeiVyM")).toBe("https://i.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.mp4");
    expect(() => gifMediaUrl("x/../../y")).toThrow();
  });
});

describe("icon background and outline", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';
  const icon = (extra: Record<string, unknown> = {}) => parseRecord({
    id: createShapeId(), type: "icon", parentId: "page:main", index: "a1",
    x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 64, h: 64, svg, name: "box", color: "black", ...extra },
  });
  it("parses an icon without the new fields", () => {
    const r = icon();
    expect(r).not.toBeNull();
    expect(r && "props" in r && (r.props as Record<string, unknown>).fill).toBeUndefined();
  });
  it("parses fill, fillColor and strokeColor", () => {
    const r = icon({ fill: "solid", fillColor: "white", strokeColor: "red" });
    expect(r).not.toBeNull();
    expect(r && "props" in r ? r.props : null).toMatchObject({ fill: "solid", fillColor: "white", strokeColor: "red" });
  });
  it("rejects a bad fill or color", () => {
    expect(icon({ fill: "glow" })).toBeNull();
    expect(icon({ fillColor: "#fff" })).toBeNull();
    expect(icon({ strokeColor: "chartreuse" })).toBeNull();
  });
});
