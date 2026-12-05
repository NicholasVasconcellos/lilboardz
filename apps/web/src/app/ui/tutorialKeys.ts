/** Keymap hooks for the guided tutorial (ui-hosted actions are registered from ui/, see keymap.test.ts). */
import type { Editor } from "../engine/editor";
import type { KeyHandler } from "../engine/keymap";
import { useAction } from "./useEditor";

/** F6: move focus from the board to the tutorial card. */
export function useCoachFocusKey(editor: Editor | null, fn: KeyHandler): void {
  useAction(editor, "tutorial.focusCoach", fn);
}
