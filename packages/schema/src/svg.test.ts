import { describe, it, expect } from "vitest";
import { isSafeSvg, sanitizeSvg, SvgError } from "./svg";
import { normalizePack, packFromFiles, PackError, searchShapes, PACK_FORMAT } from "./packs";
import { createShapeId, parseRecord } from "./index";

const ok = `<?xml version="1.0"?><!-- c --><!DOCTYPE svg [<!ENTITY x "boom">]><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" xmlns:inkscape="x" inkscape:version="1"><metadata>m</metadata><path d="M0 0L24 24" stroke="currentColor"/><text>a &lt; b &x;</text></svg>`;

describe("sanitizeSvg", () => {
  it("cleans editor junk and adds a viewBox", () => {
    const c = sanitizeSvg(ok);
    expect(c.svg).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0L24 24" stroke="currentColor"/><text>a &lt; b </text></svg>`);
    expect(c.recolorable).toBe(true);
    expect(c.width).toBe(24);
    expect(isSafeSvg(c.svg)).toBe(true);
  });

  it("drops scripts, handlers, external links and css urls", () => {
    const evil = `<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><foreignObject><div/></foreignObject>
      <a href="javascript:alert(1)"><rect width="1" height="1"/></a>
      <image href="https://evil.example/x.png"/><image xlink:href="data:image/png;base64,AAAA"/>
      <use href="#ok"/><use xlink:href="http://x/y.svg#a"/>
      <rect style="fill:url(https://x/y)" fill="url(#g)" onclick="x()"/>
      <style>@import url(https://x);</style><style>.a{fill:red}</style>
      <animate attributeName="href" to="javascript:alert(1)"/><set attributeName="onload"/></svg>`;
    const c = sanitizeSvg(evil);
    expect(c.svg.replace(`xmlns="http://www.w3.org/2000/svg"`, "")).not.toMatch(/script|onload|onclick|javascript|https?:|foreignObject|@import|animate|<set|<a/i);
    expect(c.svg).toContain(`href="data:image/png;base64,AAAA"`);
    expect(c.svg).toContain(`<use href="#ok"/>`);
    expect(c.svg).toContain(`fill="url(#g)"`);
    expect(c.svg).toContain(`.a{fill:red}`);
    expect(isSafeSvg(c.svg)).toBe(true);
  });

  it("rejects non-svg and sizeless svg", () => {
    expect(() => sanitizeSvg("<html/>")).toThrow(SvgError);
    expect(() => sanitizeSvg("<svg><path d='M0 0'/></svg>")).toThrow(SvgError);
  });

  it("isSafeSvg rejects raw dangerous markup", () => {
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="x"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><image href="http://x"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg><rect/></svg>`)).toBe(false);
  });
});

describe("isSafeSvg is the sanitizer's fixed point", () => {
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">`;
  it("rejects quoting, namespace and css-escape bypasses", () => {
    for (const body of [
      `<image href='http://x/y.png'/>`,
      `<image href=http://x/y.png />`,
      `<use href='http://x/y.svg#a'/>`,
      `<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>`,
      `<rect style="fill:\\75 rl(http://x)"/>`,
      `<style>.a{fill:\\75 rl(http://x)}</style>`,
      `<rect style="fill:image-set('http://x/a.png' 1x)"/>`,
      `<style>@font-face{font-family:a;src:url(#x)}</style>`,
      `<rect width="1" height="1" width="2"/>`,
    ]) expect(isSafeSvg(head + body + "</svg>"), body).toBe(false);
  });

  it("unsafe css is dropped by the sanitizer", () => {
    const c = sanitizeSvg(`${head}<rect style="fill:\\75 rl(http://x)" fill="url(#a)"/><style>@font-face{src:x}</style><style>.b{fill:image-set("a.png" 1x)}</style></svg>`);
    expect(c.svg).toBe(`${head}<rect fill="url(#a)"/></svg>`);
  });

  it("accepts sanitizer output that the old regex check refused", () => {
    for (const body of [
      `<title>javascript: basics</title>`,
      `<text>see url(x) and "quotes" &amp; 'more'</text>`,
      `<text>a&#1;&bogus;b</text><desc>&bogus;</desc>`,
    ]) {
      const c = sanitizeSvg(head + body + "</svg>");
      expect(isSafeSvg(c.svg), c.svg).toBe(true);
      expect(sanitizeSvg(c.svg).svg).toBe(c.svg);
    }
  });

  it("rejects anything not in canonical form", () => {
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect  width="1"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!-- x --></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg><script/>`)).toBe(false);
  });

  it("refuses <use> fan-out and cycles", () => {
    let defs = `<g id="g0"><rect width="1" height="1"/></g>`;
    for (let k = 1; k <= 9; k++) defs += `<g id="g${k}">${`<use href="#g${k - 1}"/>`.repeat(10)}</g>`;
    const bomb = `${head}<defs>${defs}</defs><use href="#g9"/></svg>`;
    expect(() => sanitizeSvg(bomb)).toThrow(/too many/);
    expect(isSafeSvg(bomb)).toBe(false);
    expect(() => sanitizeSvg(`${head}<g id="a"><use href="#a"/></g></svg>`)).toThrow(/cycle/);
    // Modest reuse is fine.
    const fine = `${head}<defs><g id="a"><rect width="1" height="1"/></g></defs>${`<use href="#a"/>`.repeat(50)}</svg>`;
    expect(isSafeSvg(sanitizeSvg(fine).svg)).toBe(true);
  });
});

describe("packs", () => {
  const svg = `<svg viewBox="0 0 64 32"><rect width="64" height="32" fill="currentColor"/></svg>`;

  it("normalizes a manifest and skips bad shapes", () => {
    const { pack, skipped } = normalizePack({
      format: PACK_FORMAT, id: "My Pack!", name: "My pack", homepage: "http://insecure",
      shapes: [{ id: "a", svg, tags: ["Infra"] }, { id: "a", svg }, { id: "b", svg: "<nope/>" }, { id: "c" }],
    });
    expect(pack.id).toBe("my-pack");
    expect(pack.license).toBe("unknown");
    expect(pack.homepage).toBeUndefined();
    expect(pack.shapes).toHaveLength(1);
    expect(pack.shapes[0]).toMatchObject({ id: "a", name: "A", w: 64, h: 32, recolor: true, tags: ["infra"] });
    expect(skipped.map((s) => s.reason)).toEqual(["duplicate id", expect.stringContaining("Not an SVG"), "no svg"]);
  });

  it("throws on a pack with nothing usable", () => {
    expect(() => normalizePack({ id: "x", name: "X", shapes: [{ id: "a", svg: "x" }] })).toThrow(PackError);
    expect(() => normalizePack({ name: "X" })).toThrow(PackError);
  });

  it("builds a pack from a folder of svgs", () => {
    const files = new Map([
      ["Icons/Compute/aws_lambda.svg", svg],
      ["Icons/Storage/s3.svg", svg],
      ["__MACOSX/._s3.svg", "junk"],
    ]);
    const { pack } = packFromFiles("AWS", files);
    expect(pack.shapes.map((s) => [s.id, s.name, s.tags])).toEqual([
      ["compute-aws_lambda", "Aws lambda", ["compute"]],
      ["storage-s3", "S3", ["storage"]],
    ]);
  });

  it("uses a manifest found in the files", () => {
    const files = new Map([
      ["p/pack.json", JSON.stringify({ id: "p", name: "P", license: "MIT", shapes: [{ id: "x", name: "X", file: "icons/x.svg" }] })],
      ["p/icons/x.svg", svg],
    ]);
    expect(packFromFiles("ignored", files).pack).toMatchObject({ id: "p", license: "MIT", shapes: [{ id: "x" }] });
  });

  it("searches by every word", () => {
    const shapes = [{ id: "db", name: "Database", tags: ["sql"] }, { id: "srv", name: "Server", tags: ["compute"] }];
    expect(searchShapes(shapes, "sql data").map((s) => s.id)).toEqual(["db"]);
    expect(searchShapes(shapes, "")).toHaveLength(2);
  });

  it("icon records validate their svg", () => {
    const base = { id: createShapeId(), parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {} };
    const clean = sanitizeSvg(svg).svg;
    expect(parseRecord({ ...base, type: "icon", props: { w: 64, h: 32, svg: clean, name: "x", color: "black" } })).not.toBeNull();
    expect(parseRecord({ ...base, type: "icon", props: { w: 64, h: 32, svg: "<svg onload=x>", name: "x", color: "black" } })).toBeNull();
  });
});

describe("vendor zips", () => {
  it("keeps the largest size of each icon and drops size folders from tags", () => {
    const svg = `<svg viewBox="0 0 64 64"><rect width="64" height="64"/></svg>`;
    const files = new Map([
      ["Arch/Compute/32/Arch_Amazon-EC2_32.svg", svg],
      ["Arch/Compute/64/Arch_Amazon-EC2_64.svg", svg],
      ["Arch/Storage/64/Arch_Amazon-S3_64.svg", svg],
    ]);
    const { pack } = packFromFiles("AWS", files);
    expect(pack.shapes.map((s) => [s.name, s.tags])).toEqual([["Amazon EC2", ["compute"]], ["Amazon S3", ["storage"]]]);
  });
});

describe("toSlug", () => {
  it("trims separators and stays fast on long separator runs", async () => {
    const { toSlug } = await import("./packs");
    expect(toSlug("--My Pack!--")).toBe("my-pack");
    expect(toSlug("._-")).toBe("pack");
    const t0 = Date.now();
    expect(toSlug("-".repeat(100_000) + "x" + "-".repeat(100_000))).toBe("pack");
    expect(Date.now() - t0).toBeLessThan(200);
  });
  it("isSafeSvg rejects upper-case script tags", () => {
    expect(isSafeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><SCRIPT>x</SCRIPT></svg>`)).toBe(false);
  });
});
