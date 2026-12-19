import { describe, it, expect } from "vitest";
import { parseRecord, createShapeId, createBoardId, isEmojiText, gifMediaUrl, Color, isHexColor } from "./index";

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
  it("accepts only listed icon ids", () => {
    for (const id of BOARD_ICONS) {
      expect(id).toMatch(/^[a-z]{2,16}$/);
      expect(parseBoardIcon(id)).toBe(id);
    }
    expect(new Set(BOARD_ICONS).size).toBe(40);
    for (const bad of ["<img>", 42, "constructor", "toString", "__proto__", "Rocket", "", null, undefined]) {
      expect(parseBoardIcon(bad), String(bad)).toBe("");
    }
  });
  it("maps emoji stored by older versions to ids", () => {
    const legacy = [
      "💡", "🧠", "🎯", "🚀", "📌", "📝", "📋", "📊", "📈", "🗺️",
      "🧩", "🛠️", "⚙️", "🔍", "🧪", "🎨", "✏️", "📚", "🗂️", "📅",
      "✅", "⭐", "🔥", "🌱", "🌍", "🏠", "💬", "🤝", "❤️", "🎉",
      "🐛", "🔒", "💰", "🛒", "🎵", "🎮", "☕", "🍕", "⚡", "🌈",
    ];
    const ids = legacy.map((e) => parseBoardIcon(e));
    expect(ids).toEqual([...BOARD_ICONS]);
    expect(new Set(ids).size).toBe(40);
    for (const e of legacy) expect(parseBoardIcon(e.replace(/\uFE0F/g, "")), e).toBe(parseBoardIcon(e));
    expect(parseBoardIcon("❤")).toBe("heart");
    expect(parseBoardIcon("⭐\uFE0F")).toBe("star");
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

describe("Color", () => {
  it("accepts palette names and #rrggbb, rejects anything else", () => {
    for (const ok of ["red", "light-blue", "#000000", "#A1b2C3"]) expect(Color.safeParse(ok).success).toBe(true);
    for (const bad of ["purple", "#fff", "#12345", "#1234567", "rgb(1,2,3)", "", "#gggggg", 5]) expect(Color.safeParse(bad).success).toBe(false);
    expect(isHexColor("#abcdef")).toBe(true);
    expect(isHexColor("red")).toBe(false);
  });
});

describe("dash styles", () => {
  const arrow = (dash: string) => parseRecord({
    id: createShapeId(), type: "arrow", parentId: "page:main", index: "a1",
    x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, bend: 0, color: "black", dash, size: "m", arrowheadStart: "none", arrowheadEnd: "arrow", text: "" },
  });
  it("accepts dash-dot and rejects unknown dashes", () => {
    expect(arrow("dashdot")).not.toBeNull();
    expect(arrow("dotted")).not.toBeNull();
    expect(arrow("wavy")).toBeNull();
  });
});

describe("embed shapes", () => {
  const embed = (source: unknown) => parseRecord({
    id: createShapeId(), type: "embed", parentId: "page:main", index: "a1",
    x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 640, h: 360, title: "YouTube video", source },
  });
  it("embed record parses with a provider source", () => {
    expect(embed({ provider: "youtube", id: "dQw4w9WgXcQ" })).not.toBeNull();
    expect(embed({ provider: "web", url: "https://example.com/" })).not.toBeNull();
  });
  it("embed record with extra source keys, a wrong id or a javascript: web url is rejected", () => {
    expect(embed({ provider: "youtube", id: "dQw4w9WgXcQ", src: "https://evil.example/" })).toBeNull();
    expect(embed({ provider: "youtube", id: "short" })).toBeNull();
    expect(embed({ provider: "web", url: "javascript:alert(1)" })).toBeNull();
    expect(embed({ provider: "web", url: "https://example.com" })).toBeNull(); // not normalized
    expect(embed({ provider: "evil", url: "https://example.com/" })).toBeNull();
  });
});
