/**
 * Export of an activity card's results (plan 01, 3.3): stickies in a new frame to the
 * right of the card (one undo step, board caps respected) and a CSV download.
 * Layout and CSV come from the schema (shared with MCP).
 */
import {
  MAX_RECORDS, type ShapeOf, type ShapeRecord,
} from "@open-board/schema";
import { activityCsv, EXPORT_OFFSET, MAX_EXPORT_STICKIES, planExport, type ExportPlan } from "@open-board/schema/engage";
import type { Editor } from "../app/engine/editor";

function activityOf(editor: Editor, id: string): ShapeOf<"activity"> | null {
  const s = editor.store.getShape(id);
  return s?.type === "activity" ? s : null;
}

function toRecord(editor: Editor, sh: ExportPlan["shapes"][number], frame: { id: string; x: number; y: number }, index: string): ShapeRecord {
  const base = { ...editor.baseShape(frame.x + sh.x, frame.y + sh.y, index), parentId: frame.id };
  switch (sh.type) {
    case "sticky":
      return { ...base, type: "sticky", props: { ...sh.props, align: "middle" } };
    case "text":
      return { ...base, type: "text", props: { ...sh.props, autoSize: false } };
    case "arrow":
      return {
        ...base, type: "arrow",
        props: { ...sh.props, bend: 0, size: "m", kind: "straight", arrowheadStart: "none", text: "" },
      };
  }
}

/**
 * Stickies (or the kind's export plan) in a new frame named after the question, to the
 * right of the card. One undo step. Null when the card has no results or the board is full.
 */
export function exportStickies(editor: Editor, shapeId: string, data?: unknown): { frameId: string; count: number } | null {
  const card = activityOf(editor, shapeId);
  if (!card?.results) return null;
  // `data`: uncapped live results (kinds with fullResults), else the card's snapshot.
  const plan = planExport(card.props.def, data ?? card.results.data);
  if (!plan) return null;
  const room = MAX_RECORDS - editor.store.size - 1;
  if (room <= 0) {
    editor.toast("This board is full.");
    return null;
  }
  const shapes = plan.shapes.slice(0, Math.min(MAX_EXPORT_STICKIES, room));
  const fx = card.x + card.props.w + EXPORT_OFFSET;
  const fy = card.y;
  const frame: ShapeOf<"frame"> = {
    ...editor.baseShape(fx, fy, editor.indexBelow(1)[0]),
    type: "frame",
    props: { w: plan.frame.w, h: plan.frame.h, name: plan.frame.name.slice(0, 200) },
  };
  const keys = editor.indexAbove(shapes.length);
  const recs = shapes.map((sh, i) => toRecord(editor, sh, frame, keys[i]!));
  editor.store.put([frame, ...recs]);
  if (!editor.store.getShape(frame.id)) return null;
  const count = recs.filter((r) => editor.store.has(r.id)).length;
  editor.setSelection([frame.id]);
  return { frameId: frame.id, count };
}

/** CSV for the card's results, or null. */
export function exportCsv(editor: Editor, shapeId: string, data?: unknown): string | null {
  const card = activityOf(editor, shapeId);
  if (!card?.results) return null;
  return activityCsv(card.props.def, data ?? card.results.data);
}
