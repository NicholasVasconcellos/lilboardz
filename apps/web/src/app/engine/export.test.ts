import { describe, expect, it } from "vitest";
import type { ShapeRecord } from "@open-board/schema";
import { esc, shapeToSvg } from "./export";

describe("SVG text escaping", () => {
  it("escapes markup characters", () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;");
  });

  it("strips characters XML 1.0 forbids", () => {
    expect(esc("a\u0000b\u0001c\u0008d\u000Be\u000Cf\u001Fg￾h￿")).toBe("abcdefgh");
    expect(esc("lone \uD800 high, lone \uDC00 low")).toBe("lone  high, lone  low");
  });

  it("keeps tab, newline, CR, emoji and other valid text", () => {
    expect(esc("a\tb\nc\rd 😀 é 中")).toBe("a\tb\nc\rd 😀 é 中");
  });

  it("produces parseable XML", () => {
    const text = "x\u0003<y>\uD83D";
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg"><text>${esc(text)}</text></svg>`, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(doc.documentElement.textContent).toBe("x<y>");
  });
});

describe("icon export", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';
  const icon = (extra: Record<string, unknown> = {}) => ({
    id: "shape:i", typeName: "shape", type: "icon", parentId: "page:main", index: "a1",
    x: 10, y: 20, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 64, h: 64, svg, name: "box", color: "black", ...extra },
  }) as ShapeRecord;
  const geom = { box: { x: 10, y: 20, w: 64, h: 64 }, bounds: { x: 10, y: 20, w: 64, h: 64 }, rotation: 0, outline: [], closed: true };

  it("draws the background box before the image", () => {
    const out = shapeToSvg(icon({ fill: "solid", fillColor: "white", strokeColor: "red" }), geom);
    expect(out).toMatch(/<rect [^>]*rx="[\d.]+"[^>]*stroke="[^"]+"[^>]*\/><image /);
    expect(out.indexOf("<rect")).toBeLessThan(out.indexOf("<image"));
  });

  it("has no box without fill or outline", () => {
    expect(shapeToSvg(icon(), geom)).not.toContain("<rect");
  });
});
