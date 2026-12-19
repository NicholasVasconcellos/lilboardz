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
    expect(DEFAULT_SIGNALING).toEqual(["wss://signal.lilboardz.com"]);
    expect(parseSignalingUrls("wss://a.example")).toEqual(["wss://a.example"]);
  });
});

describe("engageRoomOptions", () => {
  it("own prefix and hash; password is the id; max conns", async () => {
    const { engageRoomOptions, ENGAGE_HOST_MAX_CONNS } = await import("./index");
    const id = "AbCdEfGhIjKlMnOpQrStUv";
    const o = await engageRoomOptions(id);
    expect(o.roomName).toBe("obe1-" + createHash("sha256").update("open-board:engage:v1:" + id).digest("hex"));
    expect(o.roomName.length).toBe(69);
    expect(o.roomName).not.toBe((await roomOptions(id)).roomName);
    expect(o.password).toBe(id);
    expect(o.maxConns).toEqual({ host: ENGAGE_HOST_MAX_CONNS, participant: 8, agent: 10 });
    await expect(engageRoomOptions("bad")).rejects.toThrow();
  });
});
