import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createBoardId, roomOptions, SIGNALING, DEFAULT_SIGNALING, parseSignalingUrls, readBoardIdFromHash } from "./index";

describe("roomOptions (shared with the MCP server)", () => {
  it("keeps the v1 derivation: ob1- + sha256('open-board:room:v1:' + id)", async () => {
    const id = "AbCdEfGhIjKlMnOpQrStUv";
    const o = await roomOptions(id);
    expect(o.roomName).toBe("ob1-665f313749c6b8b04acb8e54e808e528a9f6de9cdf7ff683ad4e339a006431da");
    expect(o.password).toBe(id);
    expect(o.signaling).toEqual(SIGNALING);
  });
  it("matches an independent sha256 for random ids", async () => {
    for (let i = 0; i < 5; i++) {
      const id = createBoardId();
      const hex = createHash("sha256").update("open-board:room:v1:" + id).digest("hex");
      expect((await roomOptions(id)).roomName).toBe("ob1-" + hex);
    }
  });
  it("rejects bad ids", async () => {
    await expect(roomOptions("short")).rejects.toThrow();
    expect(readBoardIdFromHash("#<script>")).toBeNull();
  });
  it("exports SIGNALING as wss urls", () => {
    expect(SIGNALING.length).toBeGreaterThan(0);
    for (const u of SIGNALING) expect(u).toMatch(/^wss:\/\//);
    expect(parseSignalingUrls(undefined)).toEqual(DEFAULT_SIGNALING);
    expect(parseSignalingUrls("wss://a.example")).toEqual(["wss://a.example"]);
  });
});
