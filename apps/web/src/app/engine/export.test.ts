import { describe, expect, it } from "vitest";
import { esc } from "./export";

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
