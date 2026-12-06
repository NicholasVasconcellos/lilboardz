/**
 * Web adapter for text commands: turns a schema `Plan` (packages/schema/src/commands)
 * into records with the editor's current styles and writes them as one undo step.
 */
import {
  DEFAULT_PAGE_ID, MAX_RECORDS, SIDE_ANCHORS, isShape, parseRecord,
  type BindingRecord, type ShapeOf, type ShapeRecord,
} from "@open-board/schema";
import { planCommand, type Plan } from "@open-board/schema/commands";
import { newArrowProps } from "./arrows";
import type { Box, Vec } from "./camera";
import type { Editor } from "./editor";
import { boxCenter } from "./geom";
import { buildBoxShape } from "./tools";

export type ApplyResult = { ok: true; ids: string[]; top: string[] } | { ok: false; reason: "full" | "invalid" };

export interface PlanRecords {
  shapes: ShapeRecord[];
  bindings: BindingRecord[];
  /** Ids of the plan's `select` refs. */
  top: string[];
}

/** Box of a planned record (page coords). */
function boxOf(s: ShapeRecord): Box {
  const p = s.props as { w?: number; h?: number };
  return { x: s.x, y: s.y, w: p.w ?? 1, h: p.h ?? 28 };
}

/** Page box the plan will occupy when centred on `at` (ghost outline). */
export function planBox(bounds: { w: number; h: number }, at: Vec): Box {
  return { x: at.x - bounds.w / 2, y: at.y - bounds.h / 2, w: bounds.w, h: bounds.h };
}

/** Records for a plan centred on `at`, validated. Null if any record is invalid (a builder bug). */
export function planRecords(editor: Editor, plan: Plan, at: Vec): PlanRecords | null {
  const o = planBox(plan.bounds, at);
  const keys = editor.indexAbove(plan.shapes.length + plan.links.length);
  const refs = new Map<string, ShapeRecord>();
  const shapes: ShapeRecord[] = [];
  const arrowStyle = editor.typeStyles.arrow;
  plan.shapes.forEach((s, i) => {
    const key = keys[i]!;
    const base = editor.baseShape(o.x + s.x, o.y + s.y, key);
    const parent = s.parent ? refs.get(s.parent) : undefined;
    let rec: ShapeRecord;
    const props = s.props;
    if (s.type === "arrow") {
      rec = { ...base, type: "arrow", props: { ...newArrowProps(arrowStyle, { x: 0, y: 0 }), ...props } } as ShapeOf<"arrow">;
    } else if (s.type === "frame") {
      // Not buildBoxShape: it would take a new key below everything (possibly rewriting indexes).
      rec = { ...base, type: "frame", props: { w: 1, h: 1, name: "Frame", ...props } } as ShapeOf<"frame">;
    } else {
      const w = Number(props.w ?? 1), h = Number(props.h ?? 1);
      const dragged = s.type === "text" ? props.autoSize === false : true;
      const built = buildBoxShape(editor, s.type, { x: base.x, y: base.y, w, h }, dragged, base);
      rec = { ...built, index: key, props: { ...built.props, ...props } } as ShapeRecord;
    }
    if (parent) rec.parentId = parent.id;
    refs.set(s.ref, rec);
    shapes.push(rec);
  });
  // Top-level shapes (not frames) dropped inside an existing frame join it, like a new sticky.
  for (const rec of shapes) {
    if (rec.parentId !== DEFAULT_PAGE_ID || rec.type === "frame" || rec.type === "arrow") continue;
    const frame = editor.frameAt(boxCenter(boxOf(rec)), new Set());
    if (frame) rec.parentId = frame.id;
  }
  const bindings: BindingRecord[] = [];
  plan.links.forEach((l, i) => {
    const from = refs.get(l.from), to = refs.get(l.to);
    if (!from || !to) return;
    const a = boxCenter(boxOf(from)), b = boxCenter(boxOf(to));
    const arrow = {
      ...editor.baseShape(a.x, a.y, keys[plan.shapes.length + i]!),
      type: "arrow",
      props: { ...newArrowProps(arrowStyle, { x: b.x - a.x, y: b.y - a.y }), ...(l.props ?? {}), start: { x: 0, y: 0 }, end: { x: b.x - a.x, y: b.y - a.y }, bend: 0, text: "" },
    } as ShapeOf<"arrow">;
    shapes.push(arrow);
    bindings.push(
      editor.makeBinding(arrow.id, "start", from.id, SIDE_ANCHORS[l.fromSide]),
      editor.makeBinding(arrow.id, "end", to.id, SIDE_ANCHORS[l.toSide]),
    );
  });
  const outShapes: ShapeRecord[] = [];
  for (const s of shapes) {
    const r = parseRecord(s);
    if (!r || !isShape(r)) return null;
    outShapes.push(r);
  }
  const outBindings: BindingRecord[] = [];
  for (const b of bindings) {
    const r = parseRecord(b);
    if (!r || isShape(r)) return null;
    outBindings.push(r);
  }
  const top = plan.select.map((ref) => refs.get(ref)?.id).filter((x): x is string => !!x);
  return { shapes: outShapes, bindings: outBindings, top };
}

/** Writes a plan centred on `at` as one undo step, selects its `select` refs and switches to Select. */
export function applyPlan(editor: Editor, plan: Plan, at: Vec): ApplyResult {
  // Keys first: a rare index rewrite must not land inside (or split) the command's step.
  const recs = planRecords(editor, plan, at);
  if (!recs) return { ok: false, reason: "invalid" };
  const { store } = editor;
  if (store.size + recs.shapes.length + recs.bindings.length > MAX_RECORDS) return { ok: false, reason: "full" };
  editor.textEditor.stop();
  const step = store.beginStep();
  store.transact(() => {
    store.put(recs.shapes);
    store.put(recs.bindings);
  }, { merge: step });
  editor.setTool("select");
  editor.setSelection(recs.top);
  return { ok: true, ids: recs.shapes.map((s) => s.id), top: recs.top };
}

export const BOARD_FULL = "This board is full. Remove some items first.";

/** Parse and run a command line at `at`. On success shows a toast. */
export function runCommandLine(
  editor: Editor, line: string, at: Vec,
): { ok: true; count: number; noun: string; command: string } | { ok: false; message: string } {
  const r = planCommand(line);
  if (!r.ok) return { ok: false, message: r.errors[0]?.message ?? "This command can't run." };
  const res = applyPlan(editor, r.plan, at);
  if (!res.ok) return { ok: false, message: res.reason === "full" ? BOARD_FULL : "This command couldn't be built." };
  const count = res.ids.length;
  editor.toast(`Added ${r.noun} (${count} ${count === 1 ? "item" : "items"})`);
  return { ok: true, count, noun: r.noun, command: r.command };
}
