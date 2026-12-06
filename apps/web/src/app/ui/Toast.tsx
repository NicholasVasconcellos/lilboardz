import type { Editor } from "../engine/editor";
import { FlowHint } from "./FlowHint";
import { useUi } from "./useEditor";

/** Toasts and the fast build hint, in one polite live region. */
export function Toast({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  return (
    <div className="ob-toast-region" role="status" aria-live="polite">
      {ui.toast && <div className="ob-toast">{ui.toast}</div>}
      <FlowHint mode={ui.flow} />
    </div>
  );
}
