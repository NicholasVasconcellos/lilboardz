import { describe, expect, it } from "vitest";
import { csvCell, rowsToCsv, toCsv } from "./csv";

describe("csv", () => {
  it("quotes commas, quotes and newlines; CRLF; BOM", () => {
    expect(toCsv([["a,b", 'say "hi"', "x\ny"]])).toBe('﻿"a,b","say ""hi""","x\ny"\r\n');
  });
  it("guards formula cells", () => {
    for (const s of ["=1+1", "+1", "-1", "@x", "\tx", "\rx"]) expect(csvCell(s).replace(/^"/, "").startsWith("'")).toBe(true);
    expect(csvCell("ok")).toBe("ok");
  });
  it("header item,value", () => {
    expect(rowsToCsv([{ text: "Option 1", value: 2 }, { text: "B" }])).toBe("﻿item,value\r\nOption 1,2\r\nB,\r\n");
  });
});
