import { afterAll, describe, expect, it } from "vitest";
import { classic, getTheme, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import { esc, glassDefs, shapeToSvg } from "./export";
import type { ShapeGeom } from "./shapes";
import { setActiveTheme } from "./theme";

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

describe("SVG glass", () => {
  afterAll(() => setActiveTheme(classic));
  const sticky: ShapeOf<"sticky"> = {
    id: "shape:a", type: "sticky", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 200, h: 200, color: "light-blue", size: "m", align: "middle", text: "" },
  };
  const g = { rotation: 0, box: { x: 0, y: 0, w: 200, h: 200 } } as unknown as ShapeGeom;

  it("glass stickies export translucent with a sheen and bright rim", () => {
    const theme = getTheme("glass");
    setActiveTheme(theme);
    const out = shapeToSvg(sticky, g);
    expect(out).toContain(`fill-opacity="${theme.sticky.glass!.alpha}"`);
    expect(out).toContain(`stroke="${theme.sticky.glass!.highlight}"`);
    expect(out).toContain('fill="url(#ob-glass-sheen)"');
    expect(glassDefs()).toContain('<linearGradient id="ob-glass-sheen"');
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${glassDefs()}${out}</svg>`, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  });

  it("text exports with the theme's font, weight and tracking", () => {
    const theme = getTheme("3d");
    setActiveTheme(theme);
    const out = shapeToSvg({ ...sticky, props: { ...sticky.props, text: "Hello" } }, g);
    expect(out).toContain(`font-weight="${theme.typography.sticky.weight}"`);
    expect(out).toContain("letter-spacing=");
    expect(out).toContain("SF Pro Rounded");
  });

  it("other themes export opaque stickies and no glass defs", () => {
    setActiveTheme(classic);
    expect(shapeToSvg(sticky, g)).not.toContain("fill-opacity");
    expect(glassDefs()).toBe("");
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

describe("SVG embed", () => {
  it("SVG export of an embed is a linked card with escaped text and no iframe", () => {
    const s = {
      id: "shape:embed1", type: "embed", parentId: "page:main", index: "a1", x: 10, y: 20, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 640, h: 480, title: "<b>Hi</b> & bye", source: { provider: "web", url: "https://example.com/a?b=1&c=2" } },
    } as ShapeRecord;
    const out = shapeToSvg(s, { rotation: 0, box: { x: 10, y: 20, w: 640, h: 480 } } as unknown as ShapeGeom);
    expect(out).toContain('<a href="https://example.com/a?b=1&amp;c=2">');
    expect(out).toContain("&lt;b&gt;Hi&lt;/b&gt; &amp; bye");
    expect(out).toContain(">example.com</text>");
    expect(out).not.toMatch(/iframe|foreignObject|<b>/i);
    // Long titles are clipped to the card by a nested viewport inset by the padding.
    expect(out).toContain('<svg x="22" y="20" width="616" height="480" overflow="hidden">');
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${out}</svg>`, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  });
});
