import { describe, expect, it } from "vitest";
import { createBoardId } from "@open-board/schema";
import { readBoardIdFromHash, roomOptions } from "./room";
import { parseSignalingUrls, DEFAULT_SIGNALING } from "./signaling";

describe("room options", () => {
  it("never puts the board id in the room name", async () => {
    const id = createBoardId();
    const o = await roomOptions(id);
    expect(o.roomName).not.toContain(id);
    expect(o.roomName).toMatch(/^ob1-[0-9a-f]{64}$/);
    expect(o.password).toBe(id);
  });
  it("is stable for the same board", async () => {
    const id = createBoardId();
    expect((await roomOptions(id)).roomName).toBe((await roomOptions(id)).roomName);
  });
  it("rejects bad ids", async () => {
    await expect(roomOptions("short")).rejects.toThrow();
    expect(readBoardIdFromHash("#<script>")).toBeNull();
    expect(readBoardIdFromHash("#" + "a".repeat(22))).toBe("a".repeat(22));
  });
  it("only accepts wss signaling urls", () => {
    expect(parseSignalingUrls("ws://x.com,javascript:alert(1)")).toEqual(DEFAULT_SIGNALING);
    expect(parseSignalingUrls("wss://a.example, wss://b.example/path")).toEqual(["wss://a.example", "wss://b.example/path"]);
  });
});
