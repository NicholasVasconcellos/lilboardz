import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLED_FACES, clearFontCache, svgFontStyle, usedFaces } from "./svgFonts";

const fams = (svg: string) => usedFaces(svg).map((f) => `${f.family} ${f.weight}`);
const okFetch = () =>
  vi.fn(async (url: string | URL | Request) => new Response(new Uint8Array([1, 2, 3, String(url).length & 255]))) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

afterEach(() => clearFontCache());

describe("usedFaces", () => {
  it("finds bundled families in font-family stacks, escaped quotes included", () => {
    const svg = `<svg font-family="&quot;Patrick Hand&quot;, cursive"><text font-family="Caveat, cursive" font-weight="700">a</text></svg>`;
    expect(fams(svg)).toEqual(["Patrick Hand 400", "Caveat 700"]);
  });

  it("picks the closest weight and ignores system fonts", () => {
    expect(fams(`<text font-family="'Patrick Hand'" font-weight="700">a</text>`)).toEqual(["Patrick Hand 400"]);
    expect(fams(`<text font-family="Caveat" font-weight="500">a</text>`)).toEqual(["Caveat 400"]);
    expect(fams(`<svg font-family="system-ui, sans-serif"><text font-family="Inter" font-weight="700">a</text></svg>`)).toEqual([]);
  });

  it("every bundled face has a url", () => {
    for (const f of BUNDLED_FACES) expect(f.url).toMatch(/\.woff2/);
  });
});

describe("svgFontStyle", () => {
  it("returns nothing and fetches nothing without bundled fonts", async () => {
    const f = okFetch();
    expect(await svgFontStyle(`<svg font-family="sans-serif"></svg>`, f)).toBe("");
    expect(f).not.toHaveBeenCalled();
  });

  it("inlines only used faces as base64 @font-face, fetched once", async () => {
    const f = okFetch();
    const svg = `<svg font-family="Caveat, cursive"><text font-family="Caveat" font-weight="700">a</text></svg>`;
    const style = await svgFontStyle(svg, f);
    expect(style).toMatch(/^<defs><style>@font-face\{font-family:"Caveat";font-style:normal;font-weight:400;src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]+\) format\("woff2"\);\}@font-face\{[^}]*font-weight:700;/);
    expect(style).not.toContain("Patrick Hand");
    expect(f).toHaveBeenCalledTimes(2);
    await svgFontStyle(svg, f);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("skips faces whose fetch fails, and retries them later", async () => {
    const bad = vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const svg = `<text font-family="&quot;Patrick Hand&quot;">a</text>`;
    expect(await svgFontStyle(svg, bad)).toBe("");
    const thrown = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await svgFontStyle(svg, thrown)).toBe("");
    const f = okFetch();
    expect(await svgFontStyle(svg, f)).toContain(`font-family:"Patrick Hand"`);
  });

  it("encodes bytes as base64", async () => {
    const f = vi.fn(async () => new Response(new Uint8Array([0xff, 0x00, 0x41]))) as unknown as typeof fetch;
    expect(await svgFontStyle(`<text font-family="Caveat">a</text>`, f)).toContain("base64,/wBB)");
  });
});

describe("svgFontStyle timeout", () => {
  it("gives up on a stalled fetch, aborts it, and retries on the next export", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const stalled = vi.fn((_u: unknown, init?: RequestInit) => {
        signal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      }) as unknown as typeof fetch;
      const svg = `<text font-family="Caveat">a</text>`;
      const out = svgFontStyle(svg, stalled, 1000);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await out).toBe("");
      expect(signal?.aborted).toBe(true);
      const f = okFetch();
      expect(await svgFontStyle(svg, f, 1000)).toContain(`font-family:"Caveat"`);
      expect(f).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
