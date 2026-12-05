import { describe, expect, it } from "vitest";
import type { AnyRecord, ShapeOf } from "@open-board/schema";
import { parseClipboardData, serializeClipboard } from "./clipboard";
import { parseBoardFile, serializeBoard } from "./file";

const sticky: ShapeOf<"sticky"> = {
  id: "shape:clip0001", type: "sticky", parentId: "page:main", index: "a0", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text: "hello" },
};

describe("clipboard", () => {
  it("round-trips records through text/html", () => {
    const html = `<div data-open-board="${encodeURIComponent(serializeClipboard([sticky]))}">hello</div>`;
    const res = parseClipboardData(html, "hello");
    expect(res?.kind).toBe("records");
    if (res?.kind === "records") expect(res.records[0]!.id).toBe(sticky.id);
  });

  it("drops invalid records and falls back to plain text", () => {
    const payload = JSON.stringify({ type: "open-board/clipboard", schemaVersion: 1, records: [{ id: "shape:x", type: "evil" }] });
    const res = parseClipboardData(`<div data-open-board="${encodeURIComponent(payload)}"></div>`, "one\ntwo");
    expect(res).toEqual({ kind: "text", text: "one\ntwo" });
  });
});

describe(".openboard files", () => {
  it("validates on open", () => {
    const text = serializeBoard("My board", [sticky]);
    const parsed = parseBoardFile(text);
    expect(parsed.name).toBe("My board");
    expect(parsed.records).toHaveLength(1);
    const withBad = JSON.stringify({ schemaVersion: 1, records: [sticky, { id: "nope" }] });
    expect(parseBoardFile(withBad).skipped).toBe(1);
    expect(() => parseBoardFile("not json")).toThrow();
    expect(() => parseBoardFile(JSON.stringify({ schemaVersion: 99, records: [] }))).toThrow(/newer/);
  });
});

describe("clipboard and activity results", () => {
  const card = {
    id: "shape:card0001", type: "activity", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 480, h: 360, def: { kind: "future", title: "Q" } },
    results: { session: "sess1", rev: 0, state: "closed", hidden: false, respondents: 1, data: null },
  } as unknown as AnyRecord;

  it("copies and pastes a card without its results", () => {
    const json = serializeClipboard([card]);
    expect(json).not.toContain("respondents");
    // Even a payload that carries results (older client, hand-made) pastes as a draft.
    const payload = JSON.stringify({ type: "open-board/clipboard", schemaVersion: 1, records: [card] });
    const res = parseClipboardData(`<div data-open-board="${encodeURIComponent(payload)}"></div>`, "");
    expect(res?.kind).toBe("records");
    if (res?.kind === "records") {
      expect(res.records[0]!.id).toBe(card.id);
      expect("results" in res.records[0]!).toBe(false);
    }
  });
});
