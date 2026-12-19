import { describe, expect, it } from "vitest";
import { createShapeId, parseRecord, type AnyRecord } from "@open-board/schema";
import { refFor, type PinImageRef } from "@open-board/schema/engage";
import { fakePng } from "@open-board/schema/engage/testing";
import { parseBoardFile, referencedPictures, serializeBoard } from "./file";

const PNG = fakePng(320, 200, 2500);
const REF = { ...(refFor(PNG) as object), alt: "Map" } as PinImageRef;
const card = (image: PinImageRef | null) =>
  parseRecord({
    id: createShapeId(), typeName: "shape", type: "activity", parentId: "page:main", index: "a1", x: 0, y: 0, rotation: 0, opacity: 1,
    isLocked: false, meta: {}, props: { w: 480, h: 360, def: { kind: "pin", title: "Q", image } },
  }) as AnyRecord;

describe(".openboard pin pictures", () => {
  it("round-trips a pin card with its picture", () => {
    const recs = [card(REF)];
    const media = referencedPictures(recs, (id) => (id === REF.id ? PNG : undefined));
    const back = parseBoardFile(serializeBoard("B", recs, media));
    expect(back.records).toHaveLength(1);
    expect(back.media.get(REF.id)).toEqual(PNG);
  });
  it("files without media still load; no media key when nothing is referenced", () => {
    const text = serializeBoard("B", [card(null)], new Map());
    expect(JSON.parse(text).media).toBeUndefined();
    expect(parseBoardFile(text).media.size).toBe(0);
  });
  it("drops entries that fail checkMedia or that no card references", () => {
    const recs = [card(REF)];
    const bad = new Uint8Array(PNG);
    bad[1000] = bad[1000]! ^ 1;
    const obj = JSON.parse(serializeBoard("B", recs, new Map([[REF.id, bad]])));
    expect(parseBoardFile(JSON.stringify(obj)).media.size).toBe(0);
    obj.media = { ["0".repeat(32)]: "AAAA", [REF.id]: "!!not base64!!" };
    expect(parseBoardFile(JSON.stringify(obj)).media.size).toBe(0);
  });
});
