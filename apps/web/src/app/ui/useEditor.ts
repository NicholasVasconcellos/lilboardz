import { useSyncExternalStore } from "react";
import type { Editor, UiState } from "../engine/editor";

export function useUi(editor: Editor): UiState {
  return useSyncExternalStore(editor.subscribeUi, editor.getUi);
}
