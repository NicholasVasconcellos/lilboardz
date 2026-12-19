import { afterEach, describe, expect, it, vi } from "vitest";
import { LADDER, MSG, decodeUpload, encodePinImage, fitSize } from "./image";

const src = (w: number, h: number) => ({ width: w, height: h }) as unknown as CanvasImageSource & { width: number; height: number };

function mockCanvas(sizes: number[] | (() => never)) {
  const seen: Array<{ w: number; h: number; q: number }> = [];
  let i = 0;
  const orig = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    if (tag !== "canvas") return orig(tag);
    const c = { width: 0, height: 0 } as Record<string, unknown>;
    c.getContext = () => ({ fillRect: () => {}, drawImage: () => {}, set fillStyle(_v: string) {} });
    c.toBlob = (cb: (b: Blob | null) => void, _t: string, q: number) => {
      if (typeof sizes === "function") sizes();
      seen.push({ w: c.width as number, h: c.height as number, q });
      const n = (sizes as number[])[i++] ?? 10;
      cb(new Blob([new Uint8Array(n)]));
    };
    return c;
  }) as typeof document.createElement);
  return seen;
}
afterEach(() => vi.restoreAllMocks());

describe("pin image pipeline", () => {
  it("fitSize keeps the aspect ratio and never upscales", () => {
    expect(fitSize(2560, 1440, 1280)).toEqual({ w: 1280, h: 720 });
    expect(fitSize(300, 200, 1280)).toEqual({ w: 300, h: 200 });
  });
  it("ladder stops at the first blob under the cap", async () => {
    const seen = mockCanvas([400_000, 200_000, 120_000]);
    const r = await encodePinImage(src(2000, 1000));
    expect(r).toMatchObject({ ok: true, w: 1024, h: 512 });
    expect(seen.map((s) => s.q)).toEqual([0.8, 0.65, 0.7]);
    expect(r.ok && r.bytes.length).toBe(120_000);
  });
  it("all rungs too big: too detailed", async () => {
    const seen = mockCanvas(Array(LADDER.length).fill(999_999));
    expect(await encodePinImage(src(2000, 1000))).toEqual({ ok: false, error: MSG.tooDetailed });
    expect(seen).toHaveLength(LADDER.length);
  });
  it("a SecurityError from toBlob becomes 'can't be captured'", async () => {
    mockCanvas(() => {
      throw new DOMException("tainted", "SecurityError");
    });
    expect(await encodePinImage(src(500, 500))).toEqual({ ok: false, error: MSG.capture });
  });
  it("upload refuses SVG and non-images before decode", async () => {
    const decode = vi.fn();
    (globalThis as { createImageBitmap?: unknown }).createImageBitmap = decode;
    expect(await decodeUpload(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }))).toEqual({ ok: false, error: MSG.svg });
    expect(await decodeUpload(new File(["<html>"], "a.html", { type: "text/html" }))).toEqual({ ok: false, error: MSG.type });
    expect(decode).not.toHaveBeenCalled();
    decode.mockResolvedValue({ width: 10, height: 10 });
    expect(await decodeUpload(new File(["x"], "a.gif", { type: "image/gif" }))).toMatchObject({ ok: true });
    expect(decode).toHaveBeenCalledWith(expect.any(File), { imageOrientation: "from-image" });
  });
});
