import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { classic, registerKind, THEMES, type ShapeOf } from "@open-board/schema";
import { testKind } from "@open-board/schema/engage/testkind";
import type { ActivitySnapshot } from "@open-board/schema/engage";

vi.mock("./effects", async (orig) => {
  const m = await orig<typeof import("./effects")>();
  // Surfaces are drawn by the shared theme code; here we only check what the card itself paints.
  return {
    ...m,
    fillSurface: (ctx: CanvasRenderingContext2D, _p: Path2D, _b: unknown, fill: string) => {
      ctx.fillStyle = fill;
      ctx.fill();
    },
  };
});

import { activityDescription, activityModel, activitySvg, drawActivity, drawJoinCard, joinCardSvg, NO_ENGAGE, QR_DARK, QR_LIGHT, type EngageCardContext } from "./activityCard";
import { canvasKinds } from "../../engage/kinds/canvas";
import { testCard } from "../../engage/kinds/test/card";
import { qrMatrix } from "../../engage/qr";
import { ACCENT, FRAME_LABEL, INK, OUTLINE, PALETTE, setActiveTheme } from "./theme";

const offs: Array<() => void> = [];
beforeAll(() => {
  offs.push(registerKind(testKind));
});
afterAll(() => offs.forEach((f) => f()));
afterEach(() => setActiveTheme(classic));

/** 2D context stub that records text, fill styles and rects. */
function stubCtx() {
  const texts: string[] = [];
  const styles: unknown[] = [];
  const rects: Array<{ style: unknown }> = [];
  const stack: Array<Record<string, unknown>> = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "" };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    fillText: (t) => texts.push(String(t)),
    fill: () => styles.push(state.fillStyle),
    fillRect: () => {
      styles.push(state.fillStyle);
      rects.push({ style: state.fillStyle });
    },
    stroke: () => styles.push(state.strokeStyle),
    getTransform: () => ({ a: 1, b: 0 }),
    measureText: () => ({ width: 10 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, styles, rects };
}

const card = (over: { title?: string; kind?: string; results?: ActivitySnapshot | null; w?: number } = {}): ShapeOf<"activity"> => ({
  id: "shape:card0001", typeName: "shape", type: "activity", parentId: "page:main", index: "a1",
  x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: {
    w: over.w ?? 480, h: 360,
    def: { kind: over.kind ?? "test", title: over.title ?? "Which option?", anonymous: true, hideResults: false, presenterCanAnswer: false },
  },
  results: over.results ?? null,
}) as ShapeOf<"activity">;

const snap = (over: Partial<ActivitySnapshot> = {}): ActivitySnapshot => ({
  session: "sess1", rev: 0, state: "open", hidden: false, respondents: 3, data: { counts: [1, 2, 0] }, ...over,
});
const live: EngageCardContext = { liveSessionId: "sess1", joinUrl: "https://lilboardz.com/join/#abcdefghijklmnopqrstuv", participants: 7 };

const draw = (s: ShapeOf<"activity">, engage = live, zoom = 1) => {
  const c = stubCtx();
  drawActivity(c.ctx, s, { zoom, engage });
  return c;
};

describe("activity card", () => {
  beforeAll(() => {
    offs.push(canvasKinds.register(testCard));
  });

  it("draft draws the title, kind label, Draft and Not started", () => {
    const { texts } = draw(card(), NO_ENGAGE);
    expect(texts).toContain("Which option?");
    expect(texts).toContain("TEST ACTIVITY");
    expect(texts).toContain("Draft");
    expect(texts).toContain("Not started");
  });

  it("open card draws Live and the answers counter; calls drawCard with parsed results", () => {
    const spy = vi.spyOn(testCard, "drawCard");
    const s = card({ results: snap() });
    const { texts } = draw(s);
    expect(texts).toContain("Live");
    expect(texts).toContain("3 answers");
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls.at(-1)![2]).toEqual({ counts: [1, 2, 0] });
    spy.mockRestore();
  });

  it("same stored def object: drawCard gets the same parsed def and results every frame (kind caches hit)", () => {
    const spy = vi.spyOn(testCard, "drawCard");
    const s = card({ results: snap() });
    draw(s);
    draw(s);
    const [a, b] = spy.mock.calls.slice(-2);
    expect(b![1]).toBe(a![1]);
    expect(b![2]).toBe(a![2]);
    // A write replaces the def object: parsed again.
    const t = { ...s, props: { ...s.props, def: { ...s.props.def, title: "New" } } } as ShapeOf<"activity">;
    draw(t);
    expect(spy.mock.calls.at(-1)![1]).not.toBe(a![1]);
    expect((spy.mock.calls.at(-1)![1] as { title: string }).title).toBe("New");
    spy.mockRestore();
  });

  it("answers counter copy", () => {
    expect(draw(card({ results: snap({ respondents: 0 }) })).texts).toContain("No answers yet");
    expect(draw(card({ results: snap({ respondents: 1 }) })).texts).toContain("1 answer");
  });

  it("hidden card draws Results hidden and does not call drawCard", () => {
    const spy = vi.spyOn(testCard, "drawCard");
    const { texts } = draw(card({ results: snap({ hidden: true }) }));
    expect(texts).toContain("Results hidden");
    expect(texts).toContain("Live");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("a snapshot from another session draws Closed", () => {
    const { texts } = draw(card({ results: snap({ session: "old" }) }));
    expect(texts).toContain("Closed");
    expect(texts).not.toContain("Live");
  });

  it("unknown kind draws Update needed and the newer-version text without throwing", () => {
    const { texts } = draw(card({ kind: "future" }));
    expect(texts).toContain("Update needed");
    expect(texts).toContain("This activity needs a newer version of the app.");
  });

  it("results with the wrong shape: drawCard gets null", () => {
    const spy = vi.spyOn(testCard, "drawCard");
    expect(() => draw(card({ results: snap({ data: { nope: 1 } }) }))).not.toThrow();
    expect(spy.mock.calls.at(-1)![2]).toBeNull();
    spy.mockRestore();
  });

  it("a throwing kind drawer does not break the board", () => {
    const spy = vi.spyOn(testCard, "drawCard").mockImplementation(() => {
      throw new Error("boom");
    });
    expect(() => draw(card({ results: snap() }))).not.toThrow();
    spy.mockRestore();
  });

  it("long titles stop at 3 lines with an ellipsis", () => {
    const { texts } = draw(card({ title: "word ".repeat(150).trim() }));
    expect(texts.some((t) => t.endsWith("…"))).toBe(true);
  });

  it("LOD: under 120 screen px no title is drawn", () => {
    const { texts } = draw(card({ results: snap() }), live, 0.2);
    expect(texts).not.toContain("Which option?");
    expect(texts).toContain("Live");
  });

  it("every theme: draws without throwing using theme tokens only", () => {
    for (const t of THEMES) {
      setActiveTheme(t);
      const allowed = new Set<unknown>([PALETTE.white.semi, OUTLINE, INK, ACCENT, FRAME_LABEL, "", QR_DARK, QR_LIGHT]);
      for (const s of [card(), card({ results: snap() }), card({ results: snap({ hidden: true }) }), card({ kind: "future" })]) {
        const c = draw(s);
        for (const st of c.styles) expect(allowed.has(st), `${t.id}: ${String(st)}`).toBe(true);
      }
      for (const engage of [NO_ENGAGE, live]) {
        const c = stubCtx();
        drawJoinCard(c.ctx, joincard(), { zoom: 1, engage });
        for (const st of c.styles) expect(allowed.has(st), `${t.id}: ${String(st)}`).toBe(true);
      }
    }
  });
});

describe("activity description (screen reader slot)", () => {
  beforeAll(() => {
    offs.push(canvasKinds.register(testCard));
  });
  const desc = (s: ShapeOf<"activity">, engage = live) => activityDescription(activityModel(s, engage));

  it("every kind: label, title, summary, answers and status from the generic fallback", () => {
    expect(desc(card(), NO_ENGAGE)).toBe("Test activity: Which option? No answers yet. Not started. Draft.");
    expect(desc(card({ results: snap() }))).toBe("Test activity: Which option? Option 1: 1, Option 2: 2, Option 3: 0. 3 answers. Live.");
  });

  it("hidden results stay out of the text", () => {
    const t = desc(card({ results: snap({ hidden: true }) }));
    expect(t).toContain("Results hidden");
    expect(t).not.toContain("Option 2: 2");
  });

  it("a kind's describe wins; unknown kinds say they need an update", () => {
    (testCard as { describe?: unknown }).describe = () => "Custom text";
    try {
      expect(desc(card({ results: snap() }))).toBe("Custom text. Live.");
    } finally {
      delete (testCard as { describe?: unknown }).describe;
    }
    expect(desc(card({ kind: "future" }))).toContain("needs a newer version");
  });
});

const joincard = (hideQr = false): ShapeOf<"joincard"> => ({
  id: "shape:join0001", typeName: "shape", type: "joincard", parentId: "page:main", index: "a2",
  x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 360, h: 420, hideQr },
}) as ShapeOf<"joincard">;

describe("join card", () => {
  it("no session draws the placeholder text", () => {
    const c = stubCtx();
    drawJoinCard(c.ctx, joincard(), { zoom: 1, engage: NO_ENGAGE });
    expect(c.texts).toContain("Join in");
    expect(c.texts.join(" ")).toContain("Start a session to show");
    expect(c.rects.filter((r) => r.style === QR_DARK)).toHaveLength(0);
  });

  it("live draws the QR modules, the link and the count", () => {
    const c = stubCtx();
    drawJoinCard(c.ctx, joincard(), { zoom: 1, engage: live });
    const m = qrMatrix(live.joinUrl!);
    expect(c.rects.filter((r) => r.style === QR_DARK)).toHaveLength(m.dark.filter(Boolean).length);
    expect(c.texts.some((t) => t.startsWith("lilboardz.com/join/#") || t.includes("…"))).toBe(true);
    expect(c.texts).toContain("7 joined");
  });

  it("non-host tabs show no count", () => {
    const c = stubCtx();
    drawJoinCard(c.ctx, joincard(), { zoom: 1, engage: { ...live, participants: null } });
    expect(c.texts.some((t) => t.endsWith("joined"))).toBe(false);
  });

  it("hideQr draws no modules and the open-link line", () => {
    const c = stubCtx();
    drawJoinCard(c.ctx, joincard(true), { zoom: 1, engage: live });
    expect(c.rects.filter((r) => r.style === QR_DARK)).toHaveLength(0);
    expect(c.texts).toContain("Open this link to join");
  });
});

describe("SVG export", () => {
  it("escapes the activity title", () => {
    const svg = activitySvg(card({ title: "<script>alert(1)</script>", results: snap() }), live);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("Live");
  });

  it("join card has one path for the QR", () => {
    const svg = joinCardSvg(joincard(), live);
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain("Join in");
    expect(joinCardSvg(joincard(), NO_ENGAGE)).not.toContain("<path ");
  });
});
