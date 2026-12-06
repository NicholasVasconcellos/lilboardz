import { describe, expect, it } from "vitest";
import { framedBySameOrigin } from "./framing";

type Fake = { parent: Fake; location: { origin: string } };
const top = (origin: string): Fake => {
  const w = { location: { origin } } as Fake;
  w.parent = w;
  return w;
};
const child = (parent: Fake, origin: string): Fake => ({ parent, location: { origin } });
const crossOrigin = (parent: Fake): Fake => {
  const w = { parent } as Fake;
  Object.defineProperty(w, "location", { get: () => { throw new DOMException("blocked", "SecurityError"); } });
  return w;
};
const APP = "https://board.example.com";
const run = (w: Fake) => framedBySameOrigin(w as unknown as Window);

describe("framedBySameOrigin", () => {
  it("is false for a top-level page", () => expect(run(top(APP))).toBe(false));
  it("is false in this test window", () => expect(framedBySameOrigin()).toBe(false));
  it("is false when framed by another site", () => expect(run(child(crossOrigin(top("https://x.example")), APP))).toBe(false));
  it("is true when our own board frames the app", () => expect(run(child(top(APP), APP))).toBe(true));
  it("is true when a cross-origin embed inside our board frames the app", () =>
    expect(run(child(crossOrigin(top(APP)), APP))).toBe(true));
});
