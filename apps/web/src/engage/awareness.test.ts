import { describe, expect, it } from "vitest";
import { countParticipants, hostSeen, MAX_AWARENESS_READ } from "./awareness";

describe("engage awareness", () => {
  it("counts distinct participant keys; ignores hosts, malformed states and duplicates", () => {
    const states = new Map<number, unknown>([
      [1, { r: "p", k: "partkey01" }],
      [2, { r: "p", k: "partkey01" }], // same browser, second tab
      [3, { r: "p", k: "partkey02" }],
      [4, { r: "h", k: "hostkey01" }],
      [5, { r: "p", k: "bad|key" }],
      [6, { r: "x", k: "partkey03" }],
      [7, null],
      [8, "p"],
      [9, { r: "p" }],
    ]);
    expect(countParticipants(states)).toBe(2);
    expect(hostSeen(states)).toBe(true);
    expect(hostSeen(states, 4)).toBe(false);
  });

  it("stops at 500 states", () => {
    const states = new Map<number, unknown>();
    for (let i = 0; i < MAX_AWARENESS_READ + 100; i++) states.set(i, { r: "p", k: `p${String(i).padStart(6, "0")}` });
    expect(countParticipants(states)).toBe(MAX_AWARENESS_READ);
  });
  it("countParticipants adds local keys once", () => {
    const states = new Map<number, unknown>([[1, { r: "p", k: "partkey01" }]]);
    expect(countParticipants(states, ["partkey01", "partkey02"])).toBe(2);
  });
});
