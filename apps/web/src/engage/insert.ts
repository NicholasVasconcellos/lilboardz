/**
 * Create activity and join cards at the viewport center (inside the frame under it).
 * Return the new shape id, or null.
 */
import {
  ACTIVITY_DEFAULT_H, ACTIVITY_DEFAULT_W, JOINCARD_DEFAULT_H, JOINCARD_DEFAULT_W, getKind,
  type ShapeOf, type ShapeRecord, type StoredDef,
} from "@open-board/schema";
import type { Editor } from "../app/engine/editor";

function place(editor: Editor, make: (base: ReturnType<Editor["baseShape"]>) => ShapeRecord, w: number, h: number): string | null {
  const c = editor.viewCenter();
  const s = make(editor.baseShape(Math.round(c.x - w / 2), Math.round(c.y - h / 2)));
  const frame = editor.frameAt(c, new Set());
  if (frame) s.parentId = frame.id;
  editor.store.put([s]);
  if (!editor.store.getShape(s.id)) return null;
  editor.setTool("select");
  editor.setSelection([s.id]);
  return s.id;
}

export function insertActivity(editor: Editor, kind: string): string | null {
  const k = getKind(kind);
  if (!k) return null;
  const def = k.defaults() as StoredDef;
  return place(
    editor,
    (base): ShapeOf<"activity"> => ({ ...base, type: "activity", props: { w: ACTIVITY_DEFAULT_W, h: ACTIVITY_DEFAULT_H, def } }),
    ACTIVITY_DEFAULT_W,
    ACTIVITY_DEFAULT_H,
  );
}

export function insertJoinCard(editor: Editor): string | null {
  return place(
    editor,
    (base): ShapeOf<"joincard"> => ({ ...base, type: "joincard", props: { w: JOINCARD_DEFAULT_W, h: JOINCARD_DEFAULT_H, hideQr: false } }),
    JOINCARD_DEFAULT_W,
    JOINCARD_DEFAULT_H,
  );
}
