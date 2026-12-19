import { describe, it, expect } from "vitest";
import { packFromJsonText, isLooseSvgs } from "./importer";

const pack = { id: "x", name: "X", shapes: [{ id: "a", svg: `<svg viewBox="0 0 8 8"><rect width="8" height="8"/></svg>` }] };

describe("importer", () => {
  it("reads pack JSON pasted from an AI chat, with fences and prose", () => {
    const text = "Here is your pack:\n```json\n" + JSON.stringify(pack) + "\n```";
    expect(packFromJsonText(text).pack).toMatchObject({ id: "x", shapes: [{ id: "a" }] });
  });
  it("explains bad input", () => {
    expect(() => packFromJsonText("hello")).toThrow(/No JSON/);
    expect(() => packFromJsonText("{ nope }")).toThrow(/valid JSON/);
  });
  it("treats a few top-level SVG files as shapes to place, folders as packs", () => {
    const f = (path: string) => ({ path, file: new File(["<svg/>"], path) });
    expect(isLooseSvgs([f("a.svg"), f("b.svg")])).toBe(true);
    expect(isLooseSvgs([f("icons/a.svg")])).toBe(false);
    expect(isLooseSvgs([f("pack.json")])).toBe(false);
  });
});
