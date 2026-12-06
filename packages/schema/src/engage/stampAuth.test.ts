import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hmacSha256Hex, stampAuth } from "./stampAuth";

describe("stampAuth", () => {
  it("HMAC-SHA256 matches node:crypto (short and long keys, unicode)", () => {
    for (const [key, msg] of [["k", "hello"], ["x".repeat(100), "ünïcode ✓ " + "m".repeat(300)], ["", ""]] as const) {
      const k = new TextEncoder().encode(key);
      expect(hmacSha256Hex(k, msg)).toBe(createHmac("sha256", Buffer.from(k)).update(msg).digest("hex"));
    }
  });
  it("binds the board, session and activity", () => {
    const s = stampAuth("b1").seal("s", "a");
    const sig = s.sign([0, "pk", 1]);
    expect(sig).toMatch(/^[0-9a-f]{32}$/);
    expect(s.verify([0, "pk", 1], sig)).toBe(true);
    expect(s.verify([0, "pk", 2], sig)).toBe(false);
    expect(s.verify([0, "pk", 1], sig.toUpperCase())).toBe(false);
    expect(s.verify([0, "pk", 1], undefined)).toBe(false);
    expect(stampAuth("b2").seal("s", "a").verify([0, "pk", 1], sig)).toBe(false);
    expect(stampAuth("b1").seal("s2", "a").verify([0, "pk", 1], sig)).toBe(false);
    expect(stampAuth("b1").seal("s", "a2").verify([0, "pk", 1], sig)).toBe(false);
  });
});
