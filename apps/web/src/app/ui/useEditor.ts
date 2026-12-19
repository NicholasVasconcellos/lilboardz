import { useEffect, useRef, useSyncExternalStore } from "react";
import type { UiActionId } from "@open-board/schema/keymap";
import type { Editor, UiState } from "../engine/editor";
import { keyOverridesVersion, onKeyOverridesChange, type KeyHandler, type ModalScope } from "../engine/keymap";

export function useUi(editor: Editor): UiState {
  return useSyncExternalStore(editor.subscribeUi, editor.getUi);
}

/** Registers a handler for a ui-hosted action while the component is mounted. The latest fn is always called. */
export function useAction(editor: Editor | null, id: UiActionId, fn: KeyHandler): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!editor) return;
    return editor.keymap.register(id, (ctx) => ref.current(ctx));
  }, [editor, id]);
}

/** Turns a modal scope on while `active` is true. */
export function useKeyScope(editor: Editor | null, scope: ModalScope, active: boolean): void {
  useEffect(() => {
    if (!editor || !active) return;
    return editor.keymap.pushScope(scope);
  }, [editor, scope, active]);
}

/** Re-renders when custom shortcuts change, so kbd() labels stay current. */
export function useKeymapVersion(): number {
  return useSyncExternalStore(onKeyOverridesChange, keyOverridesVersion);
}
