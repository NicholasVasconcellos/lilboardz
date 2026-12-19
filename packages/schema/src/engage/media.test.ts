import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MAX_PIN_IMAGE_BYTES, checkMedia, mediaId, refFor, sha256, sniffImage } from "./media";
import { fakeJpeg, fakePng, fakeWebp } from "./testing";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

describe("sha256", () => {
  it("matches known vectors and node crypto", () => {
    expect(hex(sha256(new TextEncoder().encode("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hex(sha256(new Uint8Array()))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    for (const n of [55, 56, 63, 64, 65, 1000, 150_000]) {
      const b = fakePng(100, 100, n);
      expect(hex(sha256(b))).toBe(createHash("sha256").update(b).digest("hex"));
    }
  });
  it("mediaId is 32 lowercase hex and stable", () => {
    const b = fakePng();
    expect(mediaId(b)).toMatch(/^[0-9a-f]{32}$/);
    expect(mediaId(b)).toBe(mediaId(fakePng()));
  });
});

describe("sniffImage", () => {
  it("reads JPEG (baseline, progressive), PNG and WebP (VP8, VP8L, VP8X)", () => {
    expect(sniffImage(fakeJpeg(800, 600))).toEqual({ mime: "image/jpeg", w: 800, h: 600 });
    expect(sniffImage(fakeJpeg(1280, 720, 2000, 0xc2))).toEqual({ mime: "image/jpeg", w: 1280, h: 720 });
    expect(sniffImage(fakePng(300, 200))).toEqual({ mime: "image/png", w: 300, h: 200 });
    for (const c of ["VP8 ", "VP8L", "VP8X"] as const) expect(sniffImage(fakeWebp(321, 123, c))).toEqual({ mime: "image/webp", w: 321, h: 123 });
  });
  it("returns null for GIF, SVG, HTML, empty, truncated, no SOF, non-bytes", () => {
    const t = (s: string) => new TextEncoder().encode(s);
    expect(sniffImage(t("GIF89a\x10\x00\x10\x00"))).toBeNull();
    expect(sniffImage(t("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffImage(t("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
    expect(sniffImage(fakePng().subarray(0, 20))).toBeNull();
    expect(sniffImage(fakeJpeg().subarray(0, 22))).toBeNull();
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(sniffImage([0x89, 0x50])).toBeNull();
    expect(sniffImage("abc")).toBeNull();
  });
});

describe("checkMedia", () => {
  const bytes = fakePng(640, 480, 5000);
  const ref = refFor(bytes);
  if (typeof ref === "string") throw new Error(ref);
  it("accepts matching bytes", () => {
    expect(checkMedia(ref, bytes)).toBe(true);
    expect(checkMedia(ref, new Uint8Array(bytes))).toBe(true);
  });
  it("rejects wrong hash, length, size, mime, non-bytes", () => {
    const other = new Uint8Array(bytes);
    other[4000] = other[4000]! ^ 1;
    expect(checkMedia(ref, other)).toBe(false);
    expect(checkMedia(ref, bytes.subarray(0, 4999))).toBe(false);
    expect(checkMedia({ ...ref, w: 641 }, bytes)).toBe(false);
    expect(checkMedia({ ...ref, mime: "image/jpeg" }, bytes)).toBe(false);
    expect(checkMedia(ref, Array.from(bytes))).toBe(false);
    expect(checkMedia(ref, "x")).toBe(false);
    expect(checkMedia(null, bytes)).toBe(false);
  });
  it("refFor refuses oversize bytes and sides", () => {
    expect(typeof refFor(fakePng(640, 480, MAX_PIN_IMAGE_BYTES + 1))).toBe("string");
    expect(typeof refFor(fakePng(2000, 480))).toBe("string");
    expect(typeof refFor(fakePng(15, 480))).toBe("string");
    expect(typeof refFor(fakePng(1280, 1280, MAX_PIN_IMAGE_BYTES))).toBe("object");
  });
});
