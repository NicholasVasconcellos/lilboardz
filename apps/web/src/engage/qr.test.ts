import { describe, expect, it } from "vitest";
import { createBoardId } from "@open-board/schema";
import { displayLink, joinUrl, qrMatrix, qrPath } from "./qr";

const PROD = `https://lilboardz.com/join/#${createBoardId()}`;

describe("qr", () => {
  it("the production join URL is a 33-module code (version 4)", () => {
    expect(qrMatrix(PROD).size).toBe(33);
  });

  it("finder pattern corners are dark", () => {
    const { size, dark } = qrMatrix(PROD);
    const at = (x: number, y: number) => dark[y * size + x];
    expect(at(0, 0)).toBe(true);
    expect(at(size - 1, 0)).toBe(true);
    expect(at(0, size - 1)).toBe(true);
    expect(at(1, 1)).toBe(false); // finder ring
  });

  it("path data is plain move/line commands covering every dark module", () => {
    const { size, d } = qrPath(PROD);
    expect(size).toBe(33);
    expect(d.startsWith("M")).toBe(true);
    expect(/^[MhvzZ0-9 .-]+$/.test(d)).toBe(true);
    const runs = [...d.matchAll(/M\d+ \d+h(\d+)/g)].reduce((a, m) => a + Number(m[1]), 0);
    expect(runs).toBe(qrMatrix(PROD).dark.filter(Boolean).length);
  });

  it("join link uses the origin and base path; display drops the scheme", () => {
    const id = createBoardId();
    expect(joinUrl(id)).toBe(`${location.origin}/join/#${id}`);
    expect(displayLink(PROD)).toBe(PROD.slice("https://".length));
  });
});
