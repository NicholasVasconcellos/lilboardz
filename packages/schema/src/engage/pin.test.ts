import { describe, expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import {
  MAX_PIN_RESULT_POINTS, PIN_GRID, PinArea, PinDef, PinInput, PinResponse, PinResults, SQUARES, aggregatePins, cleanPins, hotspots, inArea,
  pickerCounts, pinExportRows, pinKind, pinToPublic, squareCentre, squareOf, type PinResponse as Resp,
} from "./pin";
import { refFor } from "./media";
import type { StoredDef } from "./types";
import {
  ENGAGE_MEDIA_MAP, MAX_BOARD_MEDIA_BYTES, MAX_ENGAGE_MEDIA_BYTES, MEDIA_MAP, MEDIA_ORPHANS_MAP, MEDIA_ORPHAN_GRACE_MS,
} from "./media";
import { boardMedia, cleanupBoardMedia, engageMedia, putBoardMedia, startBlocker, syncMedia } from "./mediaSync";
import { createRig, fakePng, kindContract, recordIsValid } from "./testing";
import { getKind } from "./registry";
import "./kinds";

kindContract(pinKind);

const base = PinDef.parse({ kind: "pin", title: "Where?" });
const def = (over: Partial<PinDef> = {}) => PinDef.parse({ ...base, ...over });
const ents = (rs: Resp[], keys?: string[]) => rs.map((data, i) => ({ key: keys?.[i] ?? `p${String(i).padStart(3, "0")}`, env: { rev: 0, at: 1000 + i, data } }));

describe("schemas", () => {
  it("defaults parse and the kind is registered", () => {
    expect(getKind("pin")).toBe(pinKind);
    expect(pinKind.defaults()).toMatchObject({ kind: "pin", image: null, maxPins: 1, correct: [], display: "dots", revealCorrect: false });
  });
  it("PinDef rejects bad values", () => {
    expect(PinDef.safeParse({ ...base, maxPins: 0 }).success).toBe(false);
    expect(PinDef.safeParse({ ...base, maxPins: 11 }).success).toBe(false);
    const a = { shape: "rect", x: 0, y: 0, w: 0.1, h: 0.1 };
    expect(PinDef.safeParse({ ...base, correct: [a, a, a, a] }).success).toBe(true);
    expect(PinDef.safeParse({ ...base, correct: [a, a, a, a, a] }).success).toBe(false);
    expect(PinArea.safeParse({ ...a, w: 0.01 }).success).toBe(false);
    expect(PinArea.safeParse({ ...a, x: 0.95 }).success).toBe(false);
    expect(PinDef.safeParse({ ...base, display: "pie" }).success).toBe(false);
    const ref = refFor(fakePng());
    expect(PinDef.safeParse({ ...base, image: { ...(ref as object), alt: "x".repeat(301) } }).success).toBe(false);
    expect(PinDef.safeParse({ ...base, image: { ...(ref as object), id: "nothex" } }).success).toBe(false);
    expect(PinDef.safeParse({ ...base, image: { ...(ref as object), alt: "Map" } }).success).toBe(true);
  });
  it("PinResponse bounds", () => {
    const p = { x: 0.5, y: 0.5 };
    expect(PinResponse.safeParse({ pins: [p] }).success).toBe(true);
    expect(PinResponse.safeParse({ pins: Array(10).fill(p) }).success).toBe(true);
    for (const bad of [[], Array(11).fill(p), [{ x: -0.01, y: 0 }], [{ x: 1.01, y: 0 }], [{ x: NaN, y: 0 }], [{ x: Infinity, y: 0 }], [{ x: "0.5", y: 0 }], [{ x: 0.5 }]]) {
      expect(PinResponse.safeParse({ pins: bad }).success).toBe(false);
    }
  });
  it("PinResults rejects a bad grid, odd points, point over 1000", () => {
    const ok = aggregatePins(base, []);
    expect(PinResults.safeParse(ok).success).toBe(true);
    expect(PinResults.safeParse({ ...ok, grid: [1] }).success).toBe(false);
    expect(PinResults.safeParse({ ...ok, points: [1] }).success).toBe(false);
    expect(PinResults.safeParse({ ...ok, points: [1, 1001] }).success).toBe(false);
  });
  it("toPublic strips source always and correct until revealed", () => {
    const d = def({ source: { type: "shapes", ids: ["shape:abcdef"] }, correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }] });
    expect(pinToPublic(d)).toMatchObject({ source: null, correct: [] });
    expect(pinToPublic({ ...d, revealCorrect: true }).correct).toHaveLength(1);
  });
  it("PinInput takes a full-size picture as a wrapped data URL", () => {
    const b64 = "A".repeat(Math.ceil(150_000 / 3) * 4);
    const wrapped = "data:image/jpeg;base64," + (b64.match(/.{1,76}/g) ?? []).join("\r\n");
    expect(PinInput.safeParse({ kind: "pin", imageBase64: wrapped }).success).toBe(true);
    expect(PinInput.safeParse({ kind: "pin", imageBase64: "A".repeat(300_000) }).success).toBe(false);
  });
  it("check enforces maxPins", () => {
    expect(pinKind.check!(def({ maxPins: 1 }), { pins: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })).toMatch(/at most 1 pin/);
    expect(pinKind.check!(def({ maxPins: 2 }), { pins: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })).toBe(true);
  });
});

describe("aggregate", () => {
  it("empty input", () => {
    const r = aggregatePins(base, []);
    expect(r).toMatchObject({ respondents: 0, pins: 0, points: [], truncated: false, correct: null });
    expect(r.grid).toHaveLength(PIN_GRID * PIN_GRID);
  });
  it("cells: a pin lands in its cell; x = 1, y = 1 in the last cell", () => {
    const r = aggregatePins(base, ents([{ pins: [{ x: 0.5, y: 0.25 }] }, { pins: [{ x: 1, y: 1 }] }]));
    expect(r.grid[6 * PIN_GRID + 12]).toBe(1);
    expect(r.grid[PIN_GRID * PIN_GRID - 1]).toBe(1);
    expect(r.points).toEqual([500, 250, 1000, 1000]);
  });
  it("extra pins dropped (response counted); duplicates once", () => {
    const r = aggregatePins(def({ maxPins: 2 }), ents([{ pins: [{ x: 0.1, y: 0.1 }, { x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }, { x: 0.3, y: 0.3 }] }]));
    expect(r).toMatchObject({ respondents: 1, pins: 2 });
  });
  it("malformed data is skipped without throwing", () => {
    const es = [...ents([{ pins: [{ x: 0.1, y: 0.1 }] }]), { key: "bad", env: { rev: 0, at: 1, data: { pins: "x" } as never } }];
    expect(aggregatePins(base, es).respondents).toBe(1);
  });
  it("700 pins: 600 points, truncated, everyone shown, grid sums to 700", () => {
    const rs: Resp[] = Array.from({ length: 70 }, (_, i) => ({ pins: Array.from({ length: 10 }, (_, j) => ({ x: (i + 0.5) / 70, y: (j + 0.5) / 10 })) }));
    const r = aggregatePins(def({ maxPins: 10 }), ents(rs));
    expect(r.points.length).toBe(MAX_PIN_RESULT_POINTS * 2);
    expect(r.truncated).toBe(true);
    expect(r.grid.reduce((a, b) => a + b, 0)).toBe(700);
    const xs = new Set<number>();
    for (let i = 0; i < r.points.length; i += 2) xs.add(r.points[i]!);
    expect(xs.size).toBe(70);
    for (let i = 2; i < r.points.length; i += 2) {
      const [ax, ay, bx, by] = [r.points[i - 2]!, r.points[i - 1]!, r.points[i]!, r.points[i + 1]!];
      expect(ax < bx || (ax === bx && ay <= by)).toBe(true);
    }
    expect(PinResults.safeParse(r).success).toBe(true);
    expect(JSON.stringify(r).length).toBeLessThan(8000);
  });
  it("same input in another order gives the same result", () => {
    const es = ents(Array.from({ length: 30 }, (_, i) => ({ pins: [{ x: (i * 7) % 30 / 30, y: (i * 11) % 30 / 30 }] })));
    expect(JSON.stringify(aggregatePins(base, [...es].reverse()))).toBe(JSON.stringify(aggregatePins(base, es)));
  });
  it("correct areas: rect edge, ellipse centre and corner, counted once per person", () => {
    const rect: PinArea = { shape: "rect", x: 0.2, y: 0.2, w: 0.2, h: 0.2 };
    const ell: PinArea = { shape: "ellipse", x: 0.6, y: 0.6, w: 0.2, h: 0.2 };
    expect(inArea({ x: 0.4, y: 0.4 }, rect)).toBe(true);
    expect(inArea({ x: 0.7, y: 0.7 }, ell)).toBe(true);
    expect(inArea({ x: 0.61, y: 0.61 }, ell)).toBe(false);
    const d = def({ maxPins: 2, correct: [rect, ell] });
    const r = aggregatePins(d, ents([{ pins: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: 0.7 }] }, { pins: [{ x: 0.9, y: 0.1 }] }]));
    expect(r.correct).toEqual({ respondents: 1, pins: 2 });
  });
});

describe("picker and export", () => {
  it("squares: A1 top left, F6 bottom right, round trip", () => {
    expect(squareOf({ x: 0, y: 0 })).toBe("A1");
    expect(squareOf({ x: 1, y: 1 })).toBe("F6");
    expect(SQUARES).toHaveLength(36);
    for (const s of SQUARES) expect(squareOf(squareCentre(s)!)).toBe(s);
    expect(squareCentre("G1")).toBeNull();
  });
  it("picker counts sum to the grid; hotspots busiest first, ties in reading order", () => {
    const r = aggregatePins(def({ maxPins: 3 }), ents([
      { pins: [squareCentre("C4")!, squareCentre("B1")!, squareCentre("A2")!] },
      { pins: [squareCentre("C4")!] },
    ]));
    expect(pickerCounts(r.grid).flat().reduce((a, b) => a + b, 0)).toBe(4);
    expect(hotspots(r.grid)).toEqual([{ square: "C4", pins: 2 }, { square: "B1", pins: 1 }, { square: "A2", pins: 1 }]);
  });
  it("export rows: correct row first, at most 36 squares", () => {
    const d = def({ correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }] });
    const r = aggregatePins(d, ents([{ pins: [{ x: 0.1, y: 0.1 }] }, { pins: [{ x: 0.9, y: 0.9 }] }]));
    const rows = pinExportRows(d, r);
    expect(rows[0]!.text).toBe("In the correct area: 1 of 2 people");
    expect(rows.slice(1).map((x) => x.text)).toEqual(["A1: 1 pin", "F6: 1 pin"]);
    const all = aggregatePins(def({ maxPins: 10 }), ents(Array.from({ length: 4 }, (_, i) => ({ pins: SQUARES.slice(i * 9, i * 9 + 9).map((s) => squareCentre(s)!) }))));
    expect(pinExportRows(base, all)).toHaveLength(36);
  });
  it("csv rows: square label and pin count", () => {
    const d = def({ correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }] });
    const r = aggregatePins(d, ents([{ pins: [{ x: 0.1, y: 0.1 }] }, { pins: [{ x: 0.9, y: 0.9 }] }]));
    expect(pinKind.csvRows!(d, r)).toEqual([["square", "pins"], ["In the correct area", "1"], ["A1", "1"], ["F6", "1"]]);
  });
  it("cleanPins rounds and clamps", () => {
    expect(cleanPins([{ x: 0.123456, y: 0.5 }], 1)).toEqual([{ x: 0.1235, y: 0.5 }]);
  });
});

// ---------------------------------------------------------------------------
// Two-doc sync with media
// ---------------------------------------------------------------------------

function pinRig(over: Partial<PinDef> = {}, size = 4000, seed = 1) {
  const rig = createRig({ participants: 3, def: { ...base, ...over } });
  const bytes = fakePng(640, 480, size, seed);
  const ref = putBoardMedia(rig.board, bytes);
  if (typeof ref === "string") throw new Error(ref);
  rig.setDef(rig.cardId, { ...rig.def(), image: { ...ref, alt: "Map" } });
  return { rig, ref, bytes };
}
const bridge = (rig: ReturnType<typeof createRig>) => rig.bridge();
const pub = (rig: ReturnType<typeof createRig>, i = 0, id = rig.cardId) => rig.parts[i]!.activity(id)!.def as PinDef;

describe("pin two-doc sync", () => {
  it("start is blocked without a picture, or when the bytes are missing", () => {
    const rig = createRig({ participants: 1, def: base });
    expect(startBlocker(rig.board, rig.def())).toMatch(/image_missing/);
    const { rig: r2, ref } = pinRig();
    expect(startBlocker(r2.board, r2.def())).toBeNull();
    boardMedia(r2.board).delete(ref.id);
    expect(startBlocker(r2.board, r2.def())).toMatch(/missing on this board/);
  });
  it("publish copies the bytes and redacts correct and source", () => {
    const { rig, ref } = pinRig({ correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }], source: { type: "upload" } });
    rig.startSession();
    rig.open();
    bridge(rig);
    const m = rig.parts[2]!.doc.getMap(ENGAGE_MEDIA_MAP).get(ref.id);
    expect(m).toBeInstanceOf(Uint8Array);
    expect(pub(rig)).toMatchObject({ correct: [], source: null });
    expect(pub(rig).image!.id).toBe(ref.id);
    // No picture bytes in any board record (props stay small).
    expect(JSON.stringify(rig.record()).length).toBeLessThan(2000);
  });
  it("the core reveal flag never publishes source; areas still follow revealCorrect", () => {
    const correct = [{ shape: "rect" as const, x: 0, y: 0, w: 0.5, h: 0.5 }];
    const { rig } = pinRig({ correct, source: { type: "shapes", ids: ["shape:frame01"] } });
    rig.startSession();
    rig.open();
    bridge(rig);
    rig.hostA.setRevealed(rig.cardId, true, rig.def() as StoredDef);
    expect(pub(rig)).toMatchObject({ source: null, correct: [] });
    bridge(rig);
    expect(pub(rig)).toMatchObject({ source: null, correct: [] });
    rig.setDef(rig.cardId, { ...rig.def(), revealCorrect: true });
    bridge(rig);
    expect(pub(rig)).toMatchObject({ source: null, correct });
  });
  it("responses, update, hide, reveal, reset", () => {
    const { rig } = pinRig({ maxPins: 2, correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }] });
    rig.startSession();
    rig.open();
    rig.parts.forEach((p, i) => p.respond(rig.cardId, rig.keys[i]!, { pins: [{ x: 0.1 * (i + 1), y: 0.1 }] }));
    bridge(rig);
    const res = () => rig.record()!.results as { respondents: number; hidden: boolean; data: PinResults };
    expect(res().respondents).toBe(3);
    expect(res().data.correct).toEqual({ respondents: 3, pins: 3 });
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { pins: [{ x: 0.9, y: 0.9 }, { x: 0.8, y: 0.9 }] });
    bridge(rig);
    expect(res()).toMatchObject({ respondents: 3, data: { pins: 4, correct: { respondents: 2, pins: 2 } } });
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { pins: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] })).toThrow(/at most 2/);
    rig.hostA.setHidden(rig.cardId, true);
    bridge(rig);
    expect(res().hidden).toBe(true);
    // Reveal: the def flag republishes the areas; hiding again removes them.
    rig.setDef(rig.cardId, { ...rig.def(), revealCorrect: true });
    bridge(rig);
    expect(pub(rig).correct).toHaveLength(1);
    rig.setDef(rig.cardId, { ...rig.def(), revealCorrect: false });
    bridge(rig);
    expect(pub(rig).correct).toHaveLength(0);
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    rig.board.transact(() => (rig.board.getMap("records").get(rig.cardId) as Y.Map<unknown>).set("results", null));
    rig.hostA.open(rig.cardId, rig.def() as never);
    bridge(rig);
    expect(res().respondents).toBe(0);
    expect(recordIsValid(rig.record())).toBe(true);
  });
  it("small pictures: the last one stays in the engage doc, so switching back sends nothing", () => {
    // Which picture stays depends on openedAt. Two opens in the same millisecond would tie and
    // fall back to id order (random ids), so give each call its own time.
    let t = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => ++t);
    onTestFinished(() => { vi.restoreAllMocks(); });
    const { rig, ref } = pinRig();
    rig.startSession();
    rig.open();
    bridge(rig);
    const b2 = fakePng(320, 240, 3000, 9);
    const ref2 = putBoardMedia(rig.board, b2);
    if (typeof ref2 === "string") throw new Error(ref2);
    const id2 = rig.addCard({ ...base, image: { ...ref2, alt: "" } });
    rig.open(id2);
    bridge(rig);
    const em = engageMedia(rig.parts[0]!.doc);
    expect(new Set(em.keys())).toEqual(new Set([ref.id, ref2.id]));
    // Back to the first one: no media write.
    rig.hostA.close(id2);
    rig.open(rig.cardId);
    let writes = 0;
    const count = () => writes++;
    engageMedia(rig.hostA.doc).observe(count);
    bridge(rig);
    engageMedia(rig.hostA.doc).unobserve(count);
    expect(writes).toBe(0);
    expect(new Set(em.keys())).toEqual(new Set([ref.id, ref2.id]));
    // A third picture pushes out the oldest one.
    const b3 = fakePng(320, 240, 3000, 11);
    const ref3 = putBoardMedia(rig.board, b3);
    if (typeof ref3 === "string") throw new Error(ref3);
    const id3 = rig.addCard({ ...base, image: { ...ref3, alt: "" } });
    rig.hostA.close(rig.cardId);
    rig.open(id3);
    bridge(rig);
    expect(new Set(em.keys())).toEqual(new Set([ref.id, ref3.id]));
  });
  it("big pictures: one picture in the engage doc (late joiner's first sync stays small)", () => {
    const { rig, ref } = pinRig({}, 100_000, 1);
    rig.startSession();
    rig.open();
    bridge(rig);
    const ref2 = putBoardMedia(rig.board, fakePng(320, 240, 100_000, 9));
    if (typeof ref2 === "string") throw new Error(ref2);
    const id2 = rig.addCard({ ...base, image: { ...ref2, alt: "" } });
    rig.open(id2);
    bridge(rig);
    const em = engageMedia(rig.parts[0]!.doc);
    expect([...em.keys()]).toEqual([ref2.id]);
    rig.hostA.close(id2);
    rig.open(rig.cardId);
    bridge(rig);
    expect([...em.keys()]).toEqual([ref.id]);
    let total = 0;
    for (const v of em.values()) total += (v as Uint8Array).length;
    expect(total).toBeLessThanOrEqual(MAX_ENGAGE_MEDIA_BYTES);
  });
  it("a peer overwriting the bytes is repaired by the bridge; junk entries are removed", () => {
    const { rig, ref, bytes } = pinRig();
    rig.startSession();
    rig.open();
    bridge(rig);
    const em = engageMedia(rig.parts[1]!.doc);
    em.set(ref.id, new Uint8Array(bytes.length));
    em.set("junk", "x".repeat(100));
    expect(syncMedia(rig.board, rig.hostA, (id) => rig.def(id))).toBe(true);
    expect([...engageMedia(rig.parts[0]!.doc).keys()]).toEqual([ref.id]);
    expect(engageMedia(rig.parts[0]!.doc).get(ref.id)).toEqual(bytes);
  });
  it("idle open activity: no further board writes", () => {
    const { rig } = pinRig();
    rig.startSession();
    rig.open();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { pins: [{ x: 0.5, y: 0.5 }] });
    bridge(rig);
    let n = 0;
    rig.board.on("update", () => n++);
    bridge(rig);
    bridge(rig);
    expect(n).toBe(0);
  });
  it("board budget and load cleanup", () => {
    const { rig, ref } = pinRig();
    let i = 0;
    let err: string | null = null;
    for (; i < 20 && !err; i++) {
      const r = putBoardMedia(rig.board, fakePng(640, 480, 150_000, 100 + i));
      if (typeof r === "string") err = r;
    }
    expect(err).toMatch(/too many pictures/);
    // Deleted cards keep their pictures for MEDIA_ORPHAN_GRACE_MS: the message says space frees up later.
    expect(err).toMatch(/a day later/);
    expect(i * 150_000).toBeLessThanOrEqual(MAX_BOARD_MEDIA_BYTES + 150_000);
    rig.board.getMap(MEDIA_MAP).set("junk", 5);
    const t0 = 1_000_000;
    const first = cleanupBoardMedia(rig.board, null, t0);
    expect(first).toEqual(["junk"]);
    // Unreferenced pictures survive the first load (another tab may undo a card delete).
    expect(boardMedia(rig.board).size).toBe(i);
    expect(cleanupBoardMedia(rig.board, null, t0 + MEDIA_ORPHAN_GRACE_MS - 1)).toEqual([]);
    const removed = cleanupBoardMedia(rig.board, null, t0 + MEDIA_ORPHAN_GRACE_MS);
    expect(removed).not.toContain(ref.id);
    expect(removed.length).toBe(i - 1);
    expect([...boardMedia(rig.board).keys()]).toEqual([ref.id]);
    expect(rig.board.getMap(MEDIA_ORPHANS_MAP).size).toBe(0);
  });
  it("load cleanup forgets the orphan mark when a card references the picture again", () => {
    const { rig } = pinRig();
    const r = putBoardMedia(rig.board, fakePng(640, 480, 1000, 7));
    if (typeof r === "string") throw new Error(r);
    cleanupBoardMedia(rig.board, null, 0);
    expect(rig.board.getMap(MEDIA_ORPHANS_MAP).get(r.id)).toBe(0);
    // A card (e.g. restored by undo) references it again.
    rig.setDef(rig.cardId, { ...rig.def(), image: r });
    expect(cleanupBoardMedia(rig.board, null, MEDIA_ORPHAN_GRACE_MS * 2)).not.toContain(r.id);
    expect(rig.board.getMap(MEDIA_ORPHANS_MAP).has(r.id)).toBe(false);
  });
});
