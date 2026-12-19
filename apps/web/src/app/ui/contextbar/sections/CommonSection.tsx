/** Comment, lock and the overflow menu (arrange, duplicate, default style, delete). */
import { kbd } from "../../../engine/keymap";
import { useKeymapVersion } from "../../useEditor";
import { Icon } from "../../icons";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarButton, BarGroup, MenuItem, Popover, usePopover } from "../parts";

export function CommonSection({ editor, sel }: SectionProps) {
  useKeymapVersion(); // labels follow custom shortcuts
  const more = usePopover("more");
  const run = (fn: () => void) => () => {
    fn();
    more.close();
  };
  return (
    <BarGroup label="More actions">
      {editor.getUi().canPlayFlow && (
        <BarButton tour="flow-play" label={`Play flow${kbd("flow.play") ? ` · ${kbd("flow.play")}` : ""}`} onClick={() => void editor.playFlow()}>
          <Icon name="play" size={18} />
        </BarButton>
      )}
      {sel.types.length > 0 && editor.selection.size === 1 && <CommentButton editor={editor} sel={sel} />}
      <BarButton label={sel.locked ? "Unlock" : "Lock"} pressed={sel.locked} onClick={() => editor.setLocked(!sel.locked)}>
        <CbIcon name={sel.locked ? "lock" : "unlock"} />
      </BarButton>
      <Popover id="more" label="More" button={<CbIcon name="more" />} width={220}>
        <div role="menu" aria-label="More">
          <MenuItem label="Bring to front" shortcut={kbd("arrange.front")} icon={<Icon name="front" size={18} />} onClick={run(() => editor.bringToFront())} />
          <MenuItem label="Send to back" shortcut={kbd("arrange.back")} icon={<Icon name="back" size={18} />} onClick={run(() => editor.sendToBack())} />
          <MenuItem label="Duplicate" shortcut={kbd("edit.duplicate")} icon={<Icon name="duplicate" size={18} />} onClick={run(() => editor.duplicate())} />
          {editor.canSetDefault() && (
            <>
              <hr className="ob-cb-hr" />
              <MenuItem label="Set as default style" icon={<Icon name="star" size={18} />} onClick={run(() => editor.setSelectionAsDefault("device"))} />
              <MenuItem label="Set as board default" icon={<Icon name="board" size={18} />} onClick={run(() => editor.setSelectionAsDefault("board"))} />
            </>
          )}
          <hr className="ob-cb-hr" />
          <MenuItem label="Delete" shortcut={kbd("edit.delete")} danger icon={<Icon name="trash" size={18} />} onClick={run(() => editor.deleteSelection())} />
        </div>
      </Popover>
    </BarGroup>
  );
}

/** Opens the comment composer pinned to the selected shape (comments live in ui/Comments.tsx). */
function CommentButton({ editor }: SectionProps) {
  const shape = editor.selectedShapes()[0];
  if (!shape) return null;
  return (
    <BarButton label="Add comment · C" onClick={() => editor.commentOn(shape.id)}>
      <CbIcon name="comment" />
    </BarButton>
  );
}
