/** Lesson registry: text (packages/schema/src/tutorial.ts) joined with behaviour (./lessons/*). */
import { getLessonText } from "@open-board/schema";
import type { Lesson, LessonDef } from "./kit";
import { CORE_DEFS } from "./lessons/core";
import { MORE_DEFS } from "./lessons/more";

export type { Anchor, Lesson, LessonDef, StepDef, StepRunCtx, TourUi } from "./kit";

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const LESSON_DEFS: Record<string, LessonDef> = Object.fromEntries([...CORE_DEFS, ...MORE_DEFS].map((d) => [d.id, d]));

/** Text joined with behaviour; null when either is missing. */
export function getLesson(id: string): Lesson | null {
  const text = getLessonText(id);
  const def = LESSON_DEFS[id];
  return text && def ? { text, def } : null;
}
