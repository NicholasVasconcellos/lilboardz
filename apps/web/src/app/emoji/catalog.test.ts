import { describe, expect, it } from "vitest";
import { isEmojiText } from "@open-board/schema";
import data from "./emoji-data.json";
import { searchEmoji, searchStickers, STICKERS, withSkin, type EmojiRow } from "./catalog";
import { parseGiphyResponse, safePreviewUrl } from "./giphy";

const rows = data.emojis as unknown as EmojiRow[];

describe("emoji catalog", () => {
  it("every emoji, skin variant and sticker is a valid board emoji", () => {
    expect(rows.length).toBeGreaterThan(1500);
    for (const r of rows) {
      expect(isEmojiText(r[0]), r[1]).toBe(true);
      if (r[4]) for (const v of r[4].split("|")) expect(isEmojiText(v), r[1]).toBe(true);
    }
    for (const s of STICKERS) expect(isEmojiText(s.emoji), s.name).toBe(true);
  });
  it("has the eight picker categories", () => {
    expect(data.groups.map((g) => g.key)).toEqual(["people", "nature", "food", "activities", "travel", "objects", "symbols", "flags"]);
  });
  it("searches names and keywords, best first", () => {
    expect(searchEmoji(rows, "pizza")[0]![0]).toBe("🍕");
    expect(searchEmoji(rows, "thumbs up")[0]![0]).toBe("👍");
    expect(searchEmoji(rows, "zzqx")).toEqual([]);
    expect(searchStickers("party").map((s) => s.emoji)).toContain("🎉");
  });
  it("applies skin tones only where supported", () => {
    const wave = rows.find((r) => r[1] === "waving hand")!;
    expect(withSkin(wave, 0)).toBe("👋");
    expect(withSkin(wave, 3)).toBe("👋🏽");
    const pizza = rows.find((r) => r[0] === "🍕")!;
    expect(withSkin(pizza, 5)).toBe("🍕");
  });
});

describe("GIPHY response parsing", () => {
  it("keeps valid ids and GIPHY https previews only", () => {
    const hits = parseGiphyResponse({
      data: [
        { id: "3o7TKSjRrfIPjeiVyM", title: "cat", images: { fixed_width: { url: "https://media2.giphy.com/media/x/200w.gif", width: "200", height: "150" } } },
        { id: "bad/../id", images: { fixed_width: { url: "https://media.giphy.com/a.gif", width: "1", height: "1" } } },
        { id: "abcd1234", images: { fixed_width: { url: "https://evil.example/a.gif", width: "1", height: "1" } } },
        { id: "abcd5678", images: { fixed_width: { url: "http://media.giphy.com/a.gif", width: "1", height: "1" } } },
      ],
    });
    expect(hits).toEqual([{ id: "3o7TKSjRrfIPjeiVyM", title: "cat", w: 200, h: 150, preview: "https://media2.giphy.com/media/x/200w.gif" }]);
    expect(parseGiphyResponse(null)).toEqual([]);
    expect(safePreviewUrl("https://giphy.com.evil.example/x")).toBeNull();
    expect(safePreviewUrl("javascript:alert(1)")).toBeNull();
  });
});
