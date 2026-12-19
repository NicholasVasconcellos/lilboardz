/**
 * Lesson behaviour types and the seed kit (plan 11 §6.7): seed, anchor, "done when", and a scripted `simulate`
 * per step. Text lives in packages/schema/src/tutorial.ts; the two are joined by id.
 *
 * `simulate` drives the engine API. It is what "Do it for me" runs, what Skip runs when a
 * later step needs the result, and what lessons.test.ts runs to finish every lesson headlessly.
 */
import {
  createBindingId, createShapeId, DEFAULT_PAGE_ID, SIDE_ANCHORS,
  type AnyRecord, type BindingRecord, type LessonText, type ShapeOf, type ShapeRecord,
} from "@open-board/schema";
import type { Vec } from "../engine/camera";
import type { Editor, HandleId, QuickDir } from "../engine/editor";
import { keyBetween } from "../engine/fractional";
import { newArrowProps } from "../engine/arrows";
import { STICKY_SIZE, geoStrokeDefault } from "../engine/theme";
import type { ToolbarItemId } from "../prefs/toolbarLayout";
import type { TourAnchorId } from "./anchors";
import type { Predicate, StepCtx } from "./predicates";

export type Anchor =
  | { kind: "tool"; id: ToolbarItemId }
  | { kind: "ui"; id: TourAnchorId }
  /** Union box of the refs. */
  | { kind: "shape"; ref: string | string[] }
  | { kind: "selection" }
  | { kind: "handle"; id: HandleId }
  | { kind: "quickDot"; ref: string; dir: QuickDir }
  /** The "+" at an arrow's loose end (plan 10). */
  | { kind: "arrowAdd"; ref: string }
  | { kind: "none" };

/** UI the runner can ask for (the sandbox passes these; headless tests leave them out). */
export interface TourUi {
  showShortcuts(): void;
  openCommandBar(): void;
  closeCommandBar(): void;
}

export interface StepRunCtx extends StepCtx {
  ui?: TourUi;
}

export interface StepDef {
  anchor: Anchor;
  /** Used when `anchor` can't be found (not in the DOM, off screen). */
  fallbackAnchor?: Anchor;
  /** "ack" = done when the user presses the card's button (only on a last step). */
  done: Predicate | "ack";
  /** Seed refs the step works on: missing ones are put back when the step starts. */
  needs?: string[];
  /** State an earlier step leaves behind. When false, Skip runs the previous step's simulate first. */
  pre?: (ctx: StepRunCtx) => boolean;
  /** Does the step through the engine API. Must make `done` true. */
  simulate: (ctx: StepRunCtx) => void;
  /** Picture on the card. */
  demo?: "click" | "drag" | "drag-handle" | "marquee" | "keys";
}

export interface LessonDef {
  id: string;
  seed?: (kit: SeedKit) => void;
  steps: Record<string, StepDef>;
}

export interface Lesson {
  text: LessonText;
  def: LessonDef;
}

// ---------------------------------------------------------------------------
// Seed kit
// ---------------------------------------------------------------------------

export interface SeedKit {
  sticky(ref: string, x: number, y: number, text?: string): ShapeOf<"sticky">;
  geo(ref: string, x: number, y: number, o?: { geo?: string; text?: string; w?: number; h?: number }): ShapeOf<"geo">;
  /** Arrow between two refs (bound both ends) or from a ref to a free point. */
  arrow(ref: string, from: string, to: string | Vec): void;
  id(ref: string): string;
}

/** Built-in arrow look, so lessons look the same for everyone. */
const ARROW_STYLE = { color: "black", dash: "solid", size: "m", kind: "straight", arrowheadStart: "none", arrowheadEnd: "arrow" } as const;

/** Records of a lesson's seed, plus ref -> id. Fresh ids every run. */
export function buildSeed(def: LessonDef): { records: AnyRecord[]; refs: Map<string, string> } {
  const records: AnyRecord[] = [];
  const refs = new Map<string, string>();
  const shapes = new Map<string, ShapeRecord>();
  let index: string | null = null;
  const nextIndex = () => (index = keyBetween(index, null));
  const base = (ref: string, x: number, y: number) => {
    const id = createShapeId();
    refs.set(ref, id);
    return { id, parentId: DEFAULT_PAGE_ID, index: nextIndex(), x, y, rotation: 0, opacity: 1, isLocked: false, meta: {} };
  };
  const add = <T extends ShapeRecord>(ref: string, s: T): T => {
    records.push(s);
    shapes.set(ref, s);
    return s;
  };
  const center = (s: ShapeRecord) => {
    const p = s.props as { w: number; h: number };
    return { x: s.x + p.w / 2, y: s.y + p.h / 2 };
  };
  const kit: SeedKit = {
    sticky: (ref, x, y, text = "") => add(ref, {
      ...base(ref, x, y), type: "sticky",
      props: { w: STICKY_SIZE, h: STICKY_SIZE, color: "yellow", size: "m", align: "middle", text },
    } satisfies ShapeOf<"sticky">),
    geo: (ref, x, y, o = {}) => add(ref, {
      ...base(ref, x, y), type: "geo",
      props: {
        w: o.w ?? 160, h: o.h ?? 110, geo: o.geo ?? "rectangle", color: "black", fill: "white", dash: "solid", size: "m",
        align: "middle", text: o.text ?? "", ...geoStrokeDefault(),
      },
    } satisfies ShapeOf<"geo">),
    arrow: (ref, from, to) => {
      const a = shapes.get(from);
      if (!a) throw new Error(`seed arrow: unknown ref ${from}`);
      const b = typeof to === "string" ? shapes.get(to) : null;
      if (typeof to === "string" && !b) throw new Error(`seed arrow: unknown ref ${to}`);
      const ca = center(a), cb = b ? center(b) : to as Vec;
      const horizontal = Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y);
      const fromSide = horizontal ? (cb.x >= ca.x ? "right" : "left") : (cb.y >= ca.y ? "bottom" : "top");
      const toSide = ({ right: "left", left: "right", bottom: "top", top: "bottom" } as const)[fromSide];
      const arrow: ShapeOf<"arrow"> = { ...base(ref, ca.x, ca.y), type: "arrow", props: newArrowProps(ARROW_STYLE, { x: cb.x - ca.x, y: cb.y - ca.y }) };
      records.push(arrow);
      const bind = (terminal: "start" | "end", toId: string, side: keyof typeof SIDE_ANCHORS): BindingRecord => ({
        id: createBindingId(), type: "arrow", fromId: arrow.id, toId, terminal, normalizedAnchor: { ...SIDE_ANCHORS[side] }, isPrecise: true,
      });
      records.push(bind("start", a.id, fromSide));
      if (b) records.push(bind("end", b.id, toSide));
    },
    id: (ref) => {
      const id = refs.get(ref);
      if (!id) throw new Error(`seed: unknown ref ${ref}`);
      return id;
    },
  };
  def.seed?.(kit);
  return { records, refs };
}

// ---------------------------------------------------------------------------
// Helpers for simulate scripts
// ---------------------------------------------------------------------------

/** Id of a ref, or throw (a lesson bug the tests catch). */
export function need(ctx: StepCtx, ref: string): string {
  const id = ctx.ref(ref);
  if (!id) throw new Error(`tutorial: no ref ${ref}`);
  return id;
}

/** Select tool plus a fresh selection, like a click. */
export function selectRefs(ctx: StepCtx, refs: string[]) {
  ctx.editor.setTool("select");
  ctx.editor.pick(refs.map((r) => need(ctx, r)), "replace");
}

/** Arrow from shape a to shape b, bound both ends, as one local change (like drawing it). */
export function drawArrow(editor: Editor, aId: string, bId: string): string {
  const a = editor.store.getShape(aId), b = editor.store.getShape(bId);
  if (!a || !b) throw new Error("tutorial: drawArrow needs both shapes");
  const ga = editor.geom(a).box, gb = editor.geom(b).box;
  const ca = { x: ga.x + ga.w / 2, y: ga.y + ga.h / 2 }, cb = { x: gb.x + gb.w / 2, y: gb.y + gb.h / 2 };
  const right = cb.x >= ca.x;
  const arrow: ShapeOf<"arrow"> = { ...editor.baseShape(ca.x, ca.y), type: "arrow", props: newArrowProps(editor.typeStyles.arrow, { x: cb.x - ca.x, y: cb.y - ca.y }) };
  editor.store.transact(() => {
    editor.store.put([arrow]);
    editor.store.put([
      editor.makeBinding(arrow.id, "start", aId, SIDE_ANCHORS[right ? "right" : "left"]),
      editor.makeBinding(arrow.id, "end", bId, SIDE_ANCHORS[right ? "left" : "right"]),
    ]);
  });
  return arrow.id;
}

