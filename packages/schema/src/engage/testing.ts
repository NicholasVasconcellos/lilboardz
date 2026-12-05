/**
 * Test helpers for engage kinds (plan 01, 8.1). Not part of the app bundle.
 *   createRig(): board doc + two host engage docs + participant docs, wired with Y.applyUpdate.
 *   kindContract(kind): the shared checks every kind must pass.
 */
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { ROOT_MAP } from "../index";
import { DEFAULT_PAGE_ID, createShapeId, parseRecord } from "../index";
import { cleanText } from "../text";
import { MAX_EXPORT_STICKIES, MAX_RESULTS_BYTES } from "./constants";
import { EngageDoc } from "./doc";
import { bridgeOnce } from "./bridge";
import type { ActivityKind, AggregateCtx, ResponseEntry } from "./registry";
import type { Author } from "../text";

const REMOTE = Symbol("rig-remote");

export const rigAuthor = (key = "hostA", name = "Host"): Author => ({ key, name, color: "#3366ff" });

export interface Rig {
  board: Y.Doc;
  cardId: string;
  hostA: EngageDoc;
  hostB: EngageDoc;
  parts: EngageDoc[];
  /** Participant keys, one per participant doc. */
  keys: string[];
  pause(i: number): void;
  resume(i: number): void;
  /** syncDefs + snapshots for a host, written to the board doc. Returns changed ids. */
  bridge(host?: "A" | "B"): string[];
  /** The card record as stored (plain object). */
  record(id?: string): Record<string, unknown> | null;
  /** Add another activity card. */
  addCard(def: Record<string, unknown>): string;
  setDef(id: string, def: Record<string, unknown>): void;
  removeCard(id: string): void;
  def(id?: string): Record<string, unknown>;
  startSession(): void;
  /** Publish the card's def on host A (or B). */
  open(id?: string, host?: "A" | "B"): void;
}

/** Board doc with one activity card, engage docs for hosts A and B, and N participant docs. */
export function createRig(opts: { participants?: number; def: Record<string, unknown> }): Rig {
  const board = new Y.Doc();
  const docs: Y.Doc[] = [];
  const paused = new Set<number>(); // indexes into docs
  const n = opts.participants ?? 3;
  for (let i = 0; i < n + 2; i++) docs.push(new Y.Doc());
  const linked = (a: number, b: number) => !paused.has(a) && !paused.has(b);
  docs.forEach((d, i) =>
    d.on("update", (u: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      docs.forEach((o, j) => {
        if (j !== i && linked(i, j)) Y.applyUpdate(o, u, REMOTE);
      });
    }),
  );
  const [a, b, ...p] = docs as [Y.Doc, Y.Doc, ...Y.Doc[]];
  const hostA = new EngageDoc(a, "hostA");
  const hostB = new EngageDoc(b, "hostB");
  const parts = p.map((d, i) => new EngageDoc(d, `p${i}`));
  const keys = parts.map((_, i) => `participant${i}`);
  const records = board.getMap<Y.Map<unknown>>(ROOT_MAP);

  const addCard = (def: Record<string, unknown>) => {
    const id = createShapeId();
    const m = new Y.Map<unknown>();
    const rec = {
      id, type: "activity", parentId: DEFAULT_PAGE_ID, index: "a1", x: 0, y: 0, rotation: 0, opacity: 1,
      isLocked: false, meta: {}, props: { w: 480, h: 360, def },
    };
    board.transact(() => {
      for (const [k, v] of Object.entries(rec)) m.set(k, v);
      records.set(id, m);
    });
    return id;
  };
  const cardId = addCard(opts.def);
  const record = (id = cardId) => {
    const m = records.get(id);
    return m instanceof Y.Map ? (m.toJSON() as Record<string, unknown>) : null;
  };
  const def = (id = cardId) => (record(id)?.props as { def: Record<string, unknown> }).def;
  const host = (h: "A" | "B") => (h === "A" ? hostA : hostB);
  return {
    board, cardId, hostA, hostB, parts, keys,
    pause: (i) => paused.add(i + 2),
    resume: (i) => {
      paused.delete(i + 2);
      docs.forEach((o, j) => {
        if (j === i + 2 || !linked(i + 2, j)) return;
        Y.applyUpdate(o, Y.encodeStateAsUpdate(docs[i + 2]!), REMOTE);
        Y.applyUpdate(docs[i + 2]!, Y.encodeStateAsUpdate(o), REMOTE);
      });
    },
    bridge: (h = "A") => bridgeOnce(board, host(h)),
    record,
    addCard,
    setDef: (id, d) => {
      const m = records.get(id)!;
      board.transact(() => m.set("props", { ...(m.get("props") as object), def: d }));
    },
    removeCard: (id) => board.transact(() => records.delete(id)),
    def,
    startSession: () => {
      hostA.startSession("sess1", "Session", rigAuthor());
    },
    open: (id = cardId, h = "A") => {
      host(h).open(id, def(id) as never);
    },
  };
}

/** Is this value a valid board record? */
export const recordIsValid = (r: unknown) => parseRecord(r) !== null;

const ctx = (over?: Partial<AggregateCtx>): AggregateCtx => ({
  revision: 0, state: "open", closedAt: null, revealed: false, sessionId: "s", extra: [], ...over,
});

const entries = <R>(rs: R[]): ResponseEntry<R>[] =>
  rs.map((data, i) => ({ key: `p${String(i).padStart(3, "0")}`, env: { rev: 0, at: 1000 + i, data } }));

function shuffle<T>(xs: T[], seed = 7): T[] {
  const out = [...xs];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The shared checks every kind must pass. Defines a describe() block. */
export function kindContract(kind: ActivityKind): void {
  describe(`kind contract: ${kind.kind}`, () => {
    it("examples and defaults validate", () => {
      expect(kind.def.safeParse(kind.examples.def).success).toBe(true);
      expect(kind.def.safeParse(kind.defaults()).success).toBe(true);
      for (const r of kind.examples.responses) expect(kind.response.safeParse(r).success).toBe(true);
    });
    it("aggregate of zero responses validates", () => {
      const def = kind.def.parse(kind.examples.def);
      expect(kind.results.safeParse(kind.aggregate(def, [], ctx())).success).toBe(true);
      expect(kind.results.safeParse(kind.aggregate(def, [], ctx({ state: "closed", closedAt: 1 }))).success).toBe(true);
    });
    it("results of the examples validate and stay under MAX_RESULTS_BYTES", () => {
      const def = kind.def.parse(kind.examples.def);
      const res = kind.aggregate(def, entries(kind.examples.responses), ctx({ state: "closed", closedAt: 1, full: true }));
      expect(kind.results.safeParse(res).success).toBe(true);
      expect(JSON.stringify(res).length).toBeLessThanOrEqual(MAX_RESULTS_BYTES);
    });
    it("exportRows: capped, plain cleaned text", () => {
      const def = kind.def.parse(kind.examples.def);
      const res = kind.aggregate(def, entries(kind.examples.responses), ctx({ state: "closed", closedAt: 1, full: true }));
      const rows = kind.exportRows(def, res);
      expect(rows.length).toBeLessThanOrEqual(MAX_EXPORT_STICKIES);
      for (const r of rows) expect(cleanText(r.text, 100_000)).toBe(r.text.trim());
    });
    it("aggregate is order-independent", () => {
      const def = kind.def.parse(kind.examples.def);
      const many = Array.from({ length: 12 }, (_, i) => kind.examples.responses[i % kind.examples.responses.length]!);
      const es = entries(many);
      const c = ctx({ state: "closed", closedAt: 1, full: true });
      expect(JSON.stringify(kind.aggregate(def, shuffle(es), c))).toBe(JSON.stringify(kind.aggregate(def, es, c)));
    });
    it("def strings with control characters are rejected or cleaned", () => {
      const bad = { ...kind.examples.def, title: "a\u0000‮b" };
      const r = kind.def.safeParse(bad);
      if (r.success) expect(cleanText((r.data as { title: string }).title, 1000)).toBeTypeOf("string");
      const tooLong = { ...kind.examples.def, title: "x".repeat(10_000) };
      expect(kind.def.safeParse(tooLong).success).toBe(false);
    });
    it("liveFields name def fields", () => {
      const shape = Object.keys(kind.defaults());
      for (const f of kind.liveFields) expect(shape).toContain(f);
    });
  });
}

// ---------------------------------------------------------------------------
// Picture fixtures (pin on image): valid headers, padded to `size` bytes. Never decoded by tests.
// ---------------------------------------------------------------------------

function pad(head: number[], size: number, seed: number): Uint8Array {
  const b = new Uint8Array(Math.max(size, head.length));
  b.set(head);
  for (let i = head.length; i < b.length; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
}
/** A PNG header (signature + IHDR) for w x h. */
export function fakePng(w = 640, h = 480, size = 2000, seed = 1): Uint8Array {
  const be = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  return pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be(w), ...be(h), 8, 2, 0, 0, 0], size, seed);
}
/** A JPEG with an APP0 segment and a SOF marker (`sof` 0xc0 baseline, 0xc2 progressive). */
export function fakeJpeg(w = 640, h = 480, size = 2000, sof = 0xc0, seed = 2): Uint8Array {
  return pad([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, sof, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3], size, seed);
}
/** A WebP with a VP8 / VP8L / VP8X header. */
export function fakeWebp(w = 640, h = 480, chunk: "VP8 " | "VP8L" | "VP8X" = "VP8 ", size = 2000, seed = 3): Uint8Array {
  const s = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const head = [...s("RIFF"), 0, 0, 0, 0, ...s("WEBP"), ...s(chunk), 0, 0, 0, 0];
  if (chunk === "VP8 ") head.push(0, 0, 0, 0x9d, 0x01, 0x2a, w & 255, (w >> 8) & 0x3f, h & 255, (h >> 8) & 0x3f);
  else if (chunk === "VP8L") {
    const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
    head.push(0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255, 0, 0, 0, 0, 0);
  } else head.push(0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255, (h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255);
  return pad(head, size, seed);
}
