import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ENGAGE_MEDIA_MAP, PinDef, boardMedia, refFor, type PinImageRef } from "@open-board/schema/engage";
import { fakePng } from "@open-board/schema/engage/testing";
import type { ShapeOf } from "@open-board/schema";
import { BoardStore } from "../../../app/store";
import { Editor } from "../../../app/engine/editor";
import { LiveSync } from "../../../sync/live";
import { BoardSession } from "../../../sync/session";
import { EngageHost } from "../../host";
import { insertActivity } from "../../insert";

vi.mock("./image", async (orig) => ({ ...(await orig<typeof import("./image")>()), captureShapes: vi.fn(), storePicture: vi.fn() }));
import { captureShapes, storePicture } from "./image";
import { capturePending, watchPendingCaptures } from "./pending";

const PNG = fakePng(400, 300, 3000);
const REF = { ...(refFor(PNG) as object), alt: "" } as PinImageRef;

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});
const cleanup: Array<() => void> = [];
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup.splice(0).forEach((f) => f());
  vi.clearAllMocks();
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const editor = new Editor(store, el);
  const live = new LiveSync(store, "test-board", { connect: false, user: { name: "Ann", color: "#1971c2" } });
  const session = new BoardSession(editor, live);
  const host = new EngageHost(editor, session, live, { connect: false, persist: false });
  const toast = vi.spyOn(editor, "toast");
  cleanup.push(() => (host.destroy(), session.destroy(), live.destroy(), editor.destroy(), store.destroy()));
  const cardId = insertActivity(editor, "pin")!;
  const def = () => (store.getShape(cardId) as ShapeOf<"activity">).props.def as PinDef;
  const setDef = (d: Partial<PinDef>) => store.update(cardId, { props: { def: { ...def(), ...d } as never } });
  return { store, editor, host, toast, cardId, def, setDef };
}
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

describe("pin on the board host", () => {
  it("start without a picture says so and starts nothing", async () => {
    const t = mk();
    await t.host.start(t.cardId);
    expect(t.toast).toHaveBeenCalledWith("Add a picture first.");
    expect(t.host.engage).toBeNull();
  });
  it("start with a picture copies it to the engage doc; reveal writes the def flag", async () => {
    const t = mk();
    boardMedia(t.store.doc).set(REF.id, PNG);
    t.setDef({ image: REF, correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }] });
    await t.host.start(t.cardId);
    const e = t.host.engage!;
    expect(e.doc.getMap(ENGAGE_MEDIA_MAP).get(REF.id)).toEqual(PNG);
    expect((e.activity(t.cardId)!.def as PinDef).correct).toEqual([]);
    t.host.reveal(t.cardId);
    expect(t.def().revealCorrect).toBe(true);
    expect((e.activity(t.cardId)!.def as PinDef).correct).toHaveLength(1);
  });
  it("reset hides the correct area again (board def and published def)", async () => {
    const t = mk();
    boardMedia(t.store.doc).set(REF.id, PNG);
    t.setDef({ image: REF, correct: [{ shape: "rect", x: 0, y: 0, w: 0.5, h: 0.5 }] });
    await t.host.start(t.cardId);
    const e = t.host.engage!;
    t.host.stop(t.cardId);
    t.host.reveal(t.cardId);
    expect((e.activity(t.cardId)!.def as PinDef).correct).toHaveLength(1);
    t.host.reset(t.cardId);
    expect(t.def().revealCorrect).toBe(false);
    expect((e.activity(t.cardId)!.def as PinDef).correct).toEqual([]);
  });
  it("pending capture: writes the picture; empty capture clears the source", async () => {
    const t = mk();
    t.setDef({ source: { type: "shapes", ids: [t.cardId] } });
    vi.mocked(captureShapes).mockResolvedValueOnce({} as HTMLCanvasElement);
    vi.mocked(storePicture).mockImplementationOnce(async (doc) => {
      boardMedia(doc).set(REF.id, PNG);
      return REF;
    });
    expect(await capturePending(t.editor, t.cardId)).toBe(true);
    expect(t.def().image).toEqual(REF);
    // Already has a picture: nothing to do.
    expect(await capturePending(t.editor, t.cardId)).toBe(false);
    t.setDef({ image: null, source: { type: "shapes", ids: [t.cardId] } });
    vi.mocked(captureShapes).mockResolvedValueOnce(null);
    expect(await capturePending(t.editor, t.cardId)).toBe(true);
    expect(t.def().source).toBeNull();
  });
  it("the watcher captures after a jitter", async () => {
    vi.useFakeTimers();
    try {
      const t = mk();
      t.setDef({ source: { type: "shapes", ids: [t.cardId] } });
      vi.mocked(captureShapes).mockResolvedValue(null);
      const stop = watchPendingCaptures(t.editor, () => 0.5);
      expect(captureShapes).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(800);
      await flush();
      expect(captureShapes).toHaveBeenCalled();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
  it("a capture that throws is not retried on every change", async () => {
    vi.useFakeTimers();
    try {
      const t = mk();
      t.setDef({ source: { type: "shapes", ids: [t.cardId] } });
      vi.mocked(captureShapes).mockRejectedValue(new Error("boom"));
      const stop = watchPendingCaptures(t.editor, () => 0);
      await vi.advanceTimersByTimeAsync(10);
      await flush();
      expect(captureShapes).toHaveBeenCalledTimes(1);
      t.setDef({ maxPins: 2 });
      await vi.advanceTimersByTimeAsync(10);
      await flush();
      expect(captureShapes).toHaveBeenCalledTimes(1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
