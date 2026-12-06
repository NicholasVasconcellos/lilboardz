/** Key cap labels for a step on this device: follows custom shortcuts (plan 01b). */
import { formatChord, type LessonKeys } from "@open-board/schema";
import { kbd } from "../engine/keymap";
import { platform } from "../engine/platform";

export function stepKeyLabels(keys: readonly LessonKeys[] | undefined): string[] {
  const out: string[] = [];
  for (const k of keys ?? []) {
    if (k.action) {
      const s = kbd(k.action);
      if (s) out.push(s);
    } else if (k.keys?.length) out.push(k.keys.map((c) => formatChord(c, platform())).join(" / "));
    else if (k.label) out.push(k.label);
  }
  return out;
}
