/** Test helpers: a fake EngageHostApi and a fake Editor for the Engage UI tests. */
import { vi, type Mocked } from "vitest";
import type { Reaction } from "@open-board/schema/engage";
import type { Editor } from "../../engine/editor";
import type { EngageActivityView, EngageHostApi, EngageView } from "../../../engage/hostTypes";

export function activityView(p: Partial<EngageActivityView> = {}): EngageActivityView {
  return {
    id: "shape:act1",
    kind: "test",
    label: "Test activity",
    title: "Which option do we pick?",
    state: "draft",
    hidden: false,
    respondents: 0,
    oldSession: false,
    known: true,
    presenterCanAnswer: false,
    parentFrame: null,
    results: null,
    ...p,
  };
}

export function emptyView(p: Partial<EngageView> = {}): EngageView {
  return {
    link: null,
    hosting: false,
    hostPresent: false,
    session: null,
    participants: null,
    joinUrl: null,
    activities: [],
    overloaded: false,
    autostart: true,
    notice: null,
    ...p,
  };
}

export const LINK = {
  engageId: "Ab12Cd34Ef56Gh78",
  sessionId: "sess1",
  by: { key: "host-key", name: "Hana", color: "#1971c2" },
  startedAt: 1,
};

/** A live view as the host tab sees it. */
export function liveView(p: Partial<EngageView> = {}): EngageView {
  return emptyView({
    link: LINK,
    hosting: true,
    hostPresent: true,
    participants: 3,
    joinUrl: `https://lilboardz.example/join/#${LINK.engageId}`,
    ...p,
  });
}

export type FakeHost = Mocked<EngageHostApi> & { setView(v: EngageView): void; emitReaction(r: Reaction): void };

export function fakeHost(view: EngageView = emptyView()): FakeHost {
  let v = view;
  const ls = new Set<() => void>();
  const rs = new Set<(r: Reaction) => void>();
  const h = {
    getView: vi.fn(() => v),
    subscribe: vi.fn((l: () => void) => {
      ls.add(l);
      return () => void ls.delete(l);
    }),
    startSession: vi.fn(async () => {}),
    takeOver: vi.fn(async () => {}),
    endSession: vi.fn(),
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    setHidden: vi.fn(),
    reset: vi.fn(),
    reveal: vi.fn(),
    kindOp: vi.fn(),
    liveDoc: vi.fn(() => null),
    liveResults: vi.fn(() => null),
    subscribeLive: vi.fn(() => () => {}),
    exportStickies: vi.fn(() => ({ frameId: "shape:frame1", count: 3 })),
    csv: vi.fn(() => "item,value\nOption 1,2\n"),
    setReactions: vi.fn(),
    setAutostart: vi.fn(),
    onReaction: vi.fn((l: (r: Reaction) => void) => {
      rs.add(l);
      return () => void rs.delete(l);
    }),
    destroy: vi.fn(),
    setView(next: EngageView) {
      v = next;
      for (const l of ls) l();
    },
    emitReaction(r: Reaction) {
      for (const l of rs) l(r);
    },
  };
  return h as unknown as FakeHost;
}

/** Enough Editor for overlays and panels: one activity card at (0,0) sized w x h, camera at zoom 1. */
export function fakeEditor(cards: Array<{ id: string; w?: number; h?: number }> = [{ id: "shape:act1" }]) {
  const shapes = new Map(cards.map((c) => [c.id, { id: c.id, type: "activity", x: 0, y: 0, isLocked: false, props: { w: c.w ?? 480, h: c.h ?? 360, def: { kind: "test", title: "Q" } } }]));
  const ui = { cardPin: null as { id: string; item: number; label: string } | null };
  const ed = {
    toast: vi.fn(),
    camera: { x: 0, y: 0, z: 1 },
    width: 1200,
    height: 800,
    selection: new Set<string>(),
    isInteracting: false,
    pageToScreen: (p: { x: number; y: number }) => p,
    store: { getShape: (id: string) => shapes.get(id), getName: () => "Board" },
    setSelection: vi.fn(),
    contentBounds: vi.fn(() => ({ x: 0, y: 0, w: 480, h: 360 })),
    showBox: vi.fn(),
    duplicate: vi.fn(),
    deleteShapes: vi.fn(),
    subscribeCamera: () => () => {},
    subscribeFrame: () => () => {},
    subscribeUi: () => () => {},
    getUi: () => ui,
  };
  return ed as unknown as Editor & { toast: ReturnType<typeof vi.fn>; setSelection: ReturnType<typeof vi.fn>; showBox: ReturnType<typeof vi.fn> };
}
