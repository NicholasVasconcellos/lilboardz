/**
 * Pending captures (plan 11, 7): a pin card made through MCP with `imageFromShapeIds` has
 * `image: null, source: { type: "shapes" }`. Any board tab that sees one waits a random
 * 0 to 1500 ms, re-reads the def, and if the picture is still missing captures the shapes.
 * Two tabs may both capture; the def is last-writer-wins and the spare bytes are cleaned on load.
 */
import { PinDef } from "@open-board/schema/engage";
import type { Editor } from "../../../app/engine/editor";
import { captureShapes, storePicture } from "./image";

export const PENDING_JITTER_MS = 1500;

function pendingDef(editor: Editor, id: string): PinDef | null {
  const s = editor.store.getShape(id);
  if (s?.type !== "activity") return null;
  const d = PinDef.safeParse(s.props.def);
  return d.success && !d.data.image && d.data.source?.type === "shapes" ? d.data : null;
}

/** Capture one pending card now. Returns true when it wrote. */
export async function capturePending(editor: Editor, id: string): Promise<boolean> {
  const def = pendingDef(editor, id);
  if (!def || def.source?.type !== "shapes") return false;
  const ids = def.source.ids.filter((x) => editor.store.getShape(x));
  const canvas = ids.length ? await captureShapes(editor, ids) : null;
  const now = pendingDef(editor, id);
  if (!now) return false; // another tab won
  if (!canvas) {
    editor.store.update(id, { props: { def: { ...now, source: null } } });
    return true;
  }
  const ref = await storePicture(editor.store.doc, canvas);
  const again = pendingDef(editor, id);
  if (!again) return false;
  if (typeof ref === "string") {
    editor.toast(ref);
    editor.store.update(id, { props: { def: { ...again, source: null } } });
    return true;
  }
  const frame = ids.length === 1 ? editor.store.getShape(ids[0]!) : undefined;
  const alt = frame?.type === "frame" ? String((frame.props as { name?: unknown }).name ?? "").slice(0, 300) : "";
  editor.store.update(id, { props: { def: { ...again, image: { ...ref, alt } } } });
  return true;
}

/** Watch the store for pending pin cards. Returns stop. */
export function watchPendingCaptures(editor: Editor, random: () => number = Math.random): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Cards whose capture threw in this tab: not retried on every store change. */
  const failed = new Set<string>();
  let stopped = false;
  const scan = () => {
    if (stopped) return;
    for (const s of editor.store.shapes()) {
      if (s.type !== "activity" || timers.has(s.id) || failed.has(s.id) || !pendingDef(editor, s.id)) continue;
      timers.set(s.id, setTimeout(() => {
        if (stopped) return;
        void capturePending(editor, s.id)
          .catch(() => void failed.add(s.id))
          .finally(() => timers.delete(s.id));
      }, Math.floor(random() * PENDING_JITTER_MS)));
    }
  };
  const off = editor.store.subscribe(scan);
  scan();
  return () => {
    stopped = true;
    off();
    for (const t of timers.values()) clearTimeout(t);
  };
}
