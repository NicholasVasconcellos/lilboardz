import { chordParts, chordsOf } from "@open-board/schema/keymap";
import { effectiveBinding } from "../engine/keymap";
import { platform } from "../engine/platform";

/** Modifier part of an action's first chord, formatted for this platform (follows rebinding). */
function mods(id: "build.next.right" | "build.branch.right"): string {
  const p = platform();
  const c = chordsOf(effectiveBinding(id), p)[0];
  if (!c) return "";
  return chordParts(c, p).slice(0, -1).join(p === "mac" ? "" : "+");
}

/** Hint pill shown while fast building. Plain text; sits in the toast live region. */
export function BuildHint({ mode }: { mode: "chain" | "fork" | null }) {
  if (!mode) return null;
  const next = mods("build.next.right"), branch = mods("build.branch.right");
  const text =
    mode === "fork"
      ? `Branching · ${next} + arrows add from the outlined shape · Esc done`
      : `Fast build · ${next} + arrows add · ${branch} + arrows branch · Tab repeat · Esc done`;
  return <div className="ob-toast ob-build-hint">{text}</div>;
}
