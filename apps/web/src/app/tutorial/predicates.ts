/**
 * Step "done when" checks (plan 11 §6.3). Pure functions of an event and the step context.
 *
 * Rules: "do" checks only count this client's own edits (`change.local`), so undo, redo
 * and remote changes never complete a step. undone()/redone() are the only ones that look
 * at undo-manager changes. Checks read binding records, never arrow geometry.
 */
import type { ShapeRecord } from "@open-board/schema";
import type { Camera } from "../engine/camera";
import type { Editor, ToolId } from "../engine/editor";
import { groupIdOf } from "../engine/commands";
import type { StoreChange } from "../store";
import type { TourSignal } from "./signals";

export type TourEvent =
  | { kind: "store"; change: StoreChange }
  | { kind: "ui" }
  | { kind: "camera"; camera: Camera }
  | { kind: "signal"; name: TourSignal }
  | { kind: "enter" };

export interface StepBase {
  camera: Camera;
  /** Shape ids on the board when the step began. */
  ids: Set<string>;
  selection: string[];
  themeId: string;
  /** Group ids in use when the step began. */
  groups: Set<string>;
  /** Undo manager redo stack length when the step began. */
  redoLen: number;
}

export interface StepCtx {
  editor: Editor;
  /** Lesson-local ref -> record id. "$last" = last shape this client added in the lesson. */
  ref(name: string): string | undefined;
  refs: Map<string, string>;
  base: StepBase;
  /** Per-step scratch, cleared on enter. */
  memo: Record<string, unknown>;
}

export type Predicate = (ev: TourEvent, ctx: StepCtx) => boolean;

/** Predicates that only read current state. When already true on enter, the step completes after a short pause. */
const STATE = new WeakSet<Predicate>();
const state = (p: Predicate): Predicate => (STATE.add(p), p);
export const isStatePredicate = (p: Predicate) => STATE.has(p);

const localChange = (ev: TourEvent): StoreChange | null => (ev.kind === "store" && ev.change.local ? ev.change : null);
const shape = (ctx: StepCtx, ref: string): ShapeRecord | undefined => {
  const id = ctx.ref(ref);
  return id ? ctx.editor.store.getShape(id) : undefined;
};
const sameSet = (a: Iterable<string>, b: Iterable<string>) => {
  const x = new Set(a), y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

/** Shape ids joined by an arrow: arrow id -> { start, end } bound shape ids. */
function arrowEnds(editor: Editor): Map<string, { start?: string; end?: string }> {
  const out = new Map<string, { start?: string; end?: string }>();
  for (const b of editor.store.bindings()) {
    const e = out.get(b.fromId) ?? {};
    e[b.terminal] = b.toId;
    out.set(b.fromId, e);
  }
  return out;
}
function joined(editor: Editor, a: string, b: string): boolean {
  for (const e of arrowEnds(editor).values()) {
    if ((e.start === a && e.end === b) || (e.start === b && e.end === a)) return true;
  }
  return false;
}
/** Shapes added since the step began (arrows left out). */
const newShapes = (ctx: StepCtx) => ctx.editor.store.shapes().filter((s) => !ctx.base.ids.has(s.id) && s.type !== "arrow");

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

export const toolIs = (t: ToolId): Predicate => state((ev, ctx) => (ev.kind === "ui" || ev.kind === "enter") && ctx.editor.tool === t);

/** This client added a shape of `type` (one of `types`); it becomes `$last`. */
export const created = (...types: string[]): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  if (!c) return false;
  for (const id of c.added) {
    const s = ctx.editor.store.getShape(id);
    if (s && types.includes(s.type) && !ctx.base.ids.has(id)) {
      ctx.refs.set("$last", id);
      return true;
    }
  }
  return false;
};

/** One local change adds at least `n` shapes (not arrows). */
export const addedMany = (n: number): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  if (!c) return false;
  let count = 0;
  for (const id of c.added) {
    const s = ctx.editor.store.getShape(id);
    if (s && s.type !== "arrow") count++;
  }
  return count >= n;
};

/** Text editing started and then ended, leaving non-empty text on that shape. */
export const textEdited = (): Predicate => (ev, ctx) => {
  if (ev.kind !== "ui" && ev.kind !== "enter" && ev.kind !== "store") return false;
  const editing = ctx.editor.textEditor.editingId;
  if (editing) {
    ctx.memo.editing = editing;
    return false;
  }
  const id = ctx.memo.editing as string | undefined;
  if (!id) return false;
  const s = ctx.editor.store.getShape(id);
  ctx.memo.editing = undefined;
  if (!s) return false;
  const p = s.props as { text?: unknown; name?: unknown };
  const text = typeof p.text === "string" ? p.text : typeof p.name === "string" ? p.name : "";
  return text.trim().length > 0;
};

export const selected = (n: number): Predicate => state((ev, ctx) => (ev.kind === "ui" || ev.kind === "enter") && ctx.editor.selection.size >= n);
export const selectedExactly = (n: number): Predicate => state((ev, ctx) => (ev.kind === "ui" || ev.kind === "enter") && ctx.editor.selection.size === n);
/** Exactly `n` selected, every one added by a click (no marquee or select all). */
export const pickedExactly = (n: number): Predicate =>
  state((ev, ctx) => (ev.kind === "ui" || ev.kind === "enter") && ctx.editor.selection.size === n && ctx.editor.selectionOrdered);

export const selectedRef = (r: string): Predicate => selectedRefs([r]);
/** The selection is exactly these refs. */
export const selectedRefs = (rs: string[]): Predicate => state((ev, ctx) => {
  if (ev.kind !== "ui" && ev.kind !== "enter") return false;
  const ids = rs.map((r) => ctx.ref(r));
  if (ids.some((id) => !id)) return false;
  return sameSet(ctx.editor.selection, ids as string[]);
});
/** The selection is exactly these refs, picked in this order (click order). */
export const pickedInOrder = (rs: string[]): Predicate => state((ev, ctx) => {
  if (ev.kind !== "ui" && ev.kind !== "enter") return false;
  const order = ctx.editor.orderedSelection();
  const ids = rs.map((r) => ctx.ref(r));
  return !!order && order.length === ids.length && order.every((id, i) => id === ids[i]);
});

/** Local update of `r` that changed its position but not its size. */
export const moved = (r: string): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  const id = ctx.ref(r);
  if (!c || !id || !c.updated.has(id)) return false;
  const prev = c.prev.get(id) as ShapeRecord | undefined;
  const now = ctx.editor.store.getShape(id);
  if (!prev || !now) return false;
  const pw = (prev.props as { w?: number }).w, nw = (now.props as { w?: number }).w;
  const ph = (prev.props as { h?: number }).h, nh = (now.props as { h?: number }).h;
  return (prev.x !== now.x || prev.y !== now.y) && pw === nw && ph === nh;
};

/** Every ref moved (in one drag or across local changes since the step began). */
export const movedAll = (rs: string[]): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  if (!c) return false;
  const seen = (ctx.memo.moved as Set<string> | undefined) ?? new Set<string>();
  ctx.memo.moved = seen;
  for (const r of rs) {
    const id = ctx.ref(r);
    if (!id || !c.updated.has(id)) continue;
    const prev = c.prev.get(id) as ShapeRecord | undefined;
    const now = ctx.editor.store.getShape(id);
    if (prev && now && (prev.x !== now.x || prev.y !== now.y)) seen.add(r);
  }
  return rs.every((r) => seen.has(r));
};

/** One local change, not during a drag, moves at least `n` shapes. */
export const movedMany = (n: number): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  if (!c || ctx.editor.isInteracting) return false;
  let count = 0;
  for (const id of c.updated) {
    const prev = c.prev.get(id) as ShapeRecord | undefined;
    const now = ctx.editor.store.getShape(id);
    if (prev && now && now.type !== "arrow" && (prev.x !== now.x || prev.y !== now.y)) count++;
  }
  return count >= n;
};

/** Local update of `r` that changed its width or height. */
export const resized = (r: string): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  const id = ctx.ref(r);
  if (!c || !id || !c.updated.has(id)) return false;
  const prev = c.prev.get(id) as ShapeRecord | undefined;
  const now = ctx.editor.store.getShape(id);
  if (!prev || !now) return false;
  const p = prev.props as { w?: number; h?: number }, q = now.props as { w?: number; h?: number };
  return p.w !== q.w || p.h !== q.h;
};

export const removedRef = (r: string): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  const id = ctx.ref(r);
  return !!c && !!id && c.removed.has(id);
};

/**
 * Undo/redo: an undo-manager change marks it; the redo stack is read on the next UI update
 * (Yjs updates the stacks after store observers run).
 */
const undoRedo = (key: "u" | "r", test: (len: number, last: number) => boolean): Predicate => (ev, ctx) => {
  if (ev.kind === "store") {
    if (ev.change.origin === ctx.editor.store.undoManager) ctx.memo[key] = true;
    return false;
  }
  if (ev.kind !== "ui" || !ctx.memo[key]) return false;
  ctx.memo[key] = false;
  const len = ctx.editor.store.undoManager.redoStack.length;
  const last = (ctx.memo.redoLen as number | undefined) ?? ctx.base.redoLen;
  ctx.memo.redoLen = len;
  return test(len, last);
};

/** An undo ran (the redo stack grew). */
export const undone = (): Predicate => undoRedo("u", (len, last) => len > last);

/** A redo ran (the redo stack shrank). */
export const redone = (): Predicate => undoRedo("r", (len, last) => len < last);

/** Some arrow joins `a` and `b`, either direction. */
export const boundBetween = (a: string, b: string): Predicate => (ev, ctx) => {
  if (!localChange(ev)) return false;
  const x = ctx.ref(a), y = ctx.ref(b);
  return !!x && !!y && joined(ctx.editor, x, y);
};

/** Arrow `r` now ends on a shape that was not there when the step began. */
export const boundEnd = (r: string): Predicate => (ev, ctx) => {
  if (!localChange(ev)) return false;
  const id = ctx.ref(r);
  const to = id ? arrowEnds(ctx.editor).get(id)?.end : undefined;
  return !!to && !ctx.base.ids.has(to);
};

/** A new shape exists, joined to `r` by an arrow. */
export const createdLinkedFrom = (r: string): Predicate => (ev, ctx) => {
  if (!localChange(ev)) return false;
  const from = ctx.ref(r);
  if (!from) return false;
  for (const s of newShapes(ctx)) {
    if (joined(ctx.editor, from, s.id)) {
      ctx.refs.set("$last", s.id);
      return true;
    }
  }
  return false;
};

/** At least `n` shapes added since the step began, each joined by an arrow to another shape. */
export const createdLinked = (n: number): Predicate => (ev, ctx) => {
  if (!localChange(ev)) return false;
  const ends = [...arrowEnds(ctx.editor).values()].filter((e) => e.start && e.end);
  const count = newShapes(ctx).filter((s) => ends.some((e) => e.start === s.id || e.end === s.id)).length;
  return count >= n;
};

/** At least `n` shapes share one group that did not exist when the step began. */
export const grouped = (n: number): Predicate => (ev, ctx) => {
  if (!localChange(ev)) return false;
  const counts = new Map<string, number>();
  for (const s of ctx.editor.store.shapes()) {
    const g = groupIdOf(s);
    if (g && !ctx.base.groups.has(g)) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  return [...counts.values()].some((c) => c >= n);
};

/** None of these refs is in a group. */
export const ungrouped = (rs: string[]): Predicate => (ev, ctx) => {
  if (!localChange(ev)) return false;
  return rs.every((r) => {
    const s = shape(ctx, r);
    return !!s && !groupIdOf(s);
  });
};

/** Local update of `r` that changed one of these props, or its type. */
export const propChanged = (r: string, keys: string[]): Predicate => (ev, ctx) => {
  const c = localChange(ev);
  const id = ctx.ref(r);
  if (!c || !id || !c.updated.has(id)) return false;
  const prev = c.prev.get(id) as ShapeRecord | undefined;
  const now = ctx.editor.store.getShape(id);
  if (!prev || !now) return false;
  if (prev.type !== now.type) return true;
  const p = prev.props as Record<string, unknown>, q = now.props as Record<string, unknown>;
  return keys.some((k) => JSON.stringify(p[k]) !== JSON.stringify(q[k]));
};

export const themeChanged = (): Predicate => (ev, ctx) => ev.kind === "ui" && ctx.editor.getUi().themeId !== ctx.base.themeId;

/** The board moved at least `px` screen pixels at about the same zoom. */
export const panned = (px: number): Predicate => (ev, ctx) => {
  if (ev.kind !== "camera") return false;
  const b = ctx.base.camera, c = ev.camera;
  if (Math.abs(c.z / b.z - 1) > 0.15) return false;
  return Math.hypot((c.x - b.x) * c.z, (c.y - b.y) * c.z) >= px;
};

/** Zoom changed by at least `ratio` either way. */
export const zoomed = (ratio: number): Predicate => (ev, ctx) => {
  if (ev.kind !== "camera") return false;
  const r = ev.camera.z / ctx.base.camera.z;
  return r >= ratio || r <= 1 / ratio;
};

/** After a camera change, every shape is in view (zoom to fit by any means). */
export const showsAll = (): Predicate => (ev, ctx) => {
  if (ev.kind !== "camera") return false;
  const b = ctx.editor.contentBounds();
  const v = ctx.editor.viewport;
  if (!b) return false;
  return b.x >= v.x - 1 && b.y >= v.y - 1 && b.x + b.w <= v.x + v.w + 1 && b.y + b.h <= v.y + v.h + 1;
};

export const signal = (name: TourSignal): Predicate => (ev) => ev.kind === "signal" && ev.name === name;

/** Fast build mode is in `mode` ("fork" after a branch). */
export const flowMode = (mode: "chain" | "fork"): Predicate => state((ev, ctx) => {
  if (ev.kind !== "ui" && ev.kind !== "enter") return false;
  const f = ctx.editor.flow;
  return !!f && (mode === "fork" ? !!f.fork : !f.fork);
});

/** Fast build ended and no text is being edited. Needs to have seen it running first. */
export const flowEnded = (): Predicate => (ev, ctx) => {
  if (ev.kind !== "ui" && ev.kind !== "enter" && ev.kind !== "store") return false;
  if (ctx.editor.flow || ctx.editor.textEditor.editingId) {
    ctx.memo.running = true;
    return false;
  }
  return !!ctx.memo.running;
};

/** A flow play-through is running (overlay only). */
export const flowPlaying = (): Predicate => state((ev, ctx) => (ev.kind === "ui" || ev.kind === "enter") && !!ctx.editor.playback);

/**
 * The play-through stopped (Esc, Stop, a tap, or it ended). Already stopped on entry counts too
 * (e.g. Esc during the previous step's success pause), so it is a state predicate: the runner
 * only acts on an `enter` result for those.
 */
export const flowStopped = (): Predicate => state((ev, ctx) => {
  if (ev.kind !== "ui" && ev.kind !== "enter") return false;
  if (ctx.editor.playback) {
    ctx.memo.playing = true;
    return false;
  }
  return !!ctx.memo.playing || ev.kind === "enter";
});

/** An embed is open (playing) on this screen. */
export const embedOpen = (): Predicate => state((ev, ctx) => (ev.kind === "ui" || ev.kind === "enter") && !!ctx.editor.activeEmbedId);

/** Predicates in order; each must become true after the one before. */
export const seq = (...ps: Predicate[]): Predicate => (ev, ctx) => {
  let i = (ctx.memo.seq as number | undefined) ?? 0;
  if (i >= ps.length) return true;
  if (ps[i]!(ev, ctx)) {
    i += 1;
    ctx.memo.seq = i;
  }
  return i >= ps.length;
};

export const any = (...ps: Predicate[]): Predicate => {
  const p: Predicate = (ev, ctx) => ps.some((q) => q(ev, ctx));
  return ps.every(isStatePredicate) ? state(p) : p;
};
