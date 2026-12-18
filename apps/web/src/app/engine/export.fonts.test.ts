import { describe, expect, it, vi } from "vitest";
import type { Editor } from "./editor";

const order: string[] = [];
let release!: () => void;
vi.mock("./fonts", async (orig) => ({
  ...(await orig<typeof import("./fonts")>()),
  ensureThemeFonts: vi.fn(() => new Promise<void>((r) => (release = () => { order.push("fonts"); r(); }))),
}));
vi.mock("./text", async (orig) => ({
  ...(await orig<typeof import("./text")>()),
  invalidateTextMetrics: vi.fn(() => order.push("invalidate")),
}));

const { exportSvg } = await import("./export");

describe("exportSvg fonts", () => {
  it("waits for theme webfonts and resets text metrics before laying out", async () => {
    const editor = {
      zOrder: () => (order.push("layout"), []),
      sortByZ: () => [],
    } as unknown as Editor;
    const out = exportSvg(editor, null);
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    expect(await out).toBeNull();
    expect(order).toEqual(["fonts", "invalidate", "layout"]);
  });
});
