import { cleanText, type ShapeRecord } from "@open-board/schema";
import type { Reaction } from "@open-board/schema/collab";
import { MAX_PARTICIPANT_NAME } from "@open-board/schema/engage";

const NAMES: Record<string, string> = { sticky: "Sticky note", text: "Text", geo: "Shape", arrow: "Arrow", draw: "Drawing", frame: "Frame" };

/** Short plain-text label for a shape (rendered as a text node, never HTML). */
export function shapeLabel(s: ShapeRecord): string {
  const p = s.props as Record<string, unknown>;
  const t = typeof p.text === "string" && p.text.trim() ? p.text : typeof p.name === "string" && p.name.trim() ? p.name : "";
  const one = t.replace(/\s+/g, " ").trim();
  if (one) return one.length > 60 ? `${one.slice(0, 59)}…` : one;
  return NAMES[s.type] ?? s.type;
}

/** Name under a floating reaction: cleaned board-user name, or "" for anonymous audience reactions. */
export function reactionName(r: Reaction, named: boolean): string {
  return named ? cleanText(r.by.name, MAX_PARTICIPANT_NAME) : "";
}
