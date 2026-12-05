import { describe, expect, it } from "vitest";
import { reactionName } from "./labels";

const r = (name: string) => ({ id: "r1", emoji: "👍" as const, at: 1, by: { key: "k1", name, color: "#112233" } });

describe("reactionName", () => {
  it("strips bidi controls and marks, cuts to the participant-name cap", () => {
    expect(reactionName(r("‏A‮n‎n؜"), true)).toBe("Ann");
    expect(reactionName(r("x".repeat(64)), true)).toHaveLength(32);
  });
  it("audience reactions show no name", () => {
    expect(reactionName(r("Ann"), false)).toBe("");
  });
});
