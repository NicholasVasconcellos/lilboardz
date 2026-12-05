/** Comment, lock and the overflow menu (arrange, duplicate, default style, delete). */
import { isMac } from "../../../engine/editor";
import { Icon } from "../../icons";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarButton, BarGroup, MenuItem, Popover, usePopover } from "../parts";

const mod = isMac ? "⌘" : "Ctrl+";

export function CommonSection({ editor, sel }: SectionProps) {
  const more = usePopover("more");
  const run = (fn: () => void) => () => {
    fn();
    more.close();
  };
  return (
    <BarGroup label="More actions">
      {sel.types.length > 0 && editor.selection.size === 1 && <CommentButton editor={editor} sel={sel} />}
      <BarButton label={sel.locked ? "Unlock" : "Lock"} pressed={sel.locked} onClick={() => editor.setLocked(!sel.locked)}>
        <CbIcon name={sel.locked ? "lock" : "unlock"} />
      </BarButton>
      <Popover id="more" label="More" button={<CbIcon name="more" />} width={220}>
        <div role="menu" aria-label="More">
          <MenuItem label="Bring to front" shortcut="]" icon={<Icon name="front" size={18} />} onClick={run(() => editor.bringToFront())} />
          <MenuItem label="Send to back" shortcut="[" icon={<Icon name="back" size={18} />} onClick={run(() => editor.sendToBack())} />
          <MenuItem label="Duplicate" shortcut={`${mod}D`} icon={<Icon name="duplicate" size={18} />} onClick={run(() => editor.duplicate())} />
          {editor.canSetDefault() && (
            <>
              <hr className="ob-cb-hr" />
              <MenuItem label="Set as default style" icon={<Icon name="star" size={18} />} onClick={run(() => editor.setSelectionAsDefault("device"))} />
              <MenuItem label="Set as board default" icon={<Icon name="board" size={18} />} onClick={run(() => editor.setSelectionAsDefault("board"))} />
            </>
          )}
          <hr className="ob-cb-hr" />
          <MenuItem label="Delete" shortcut="Del" danger icon={<Icon name="trash" size={18} />} onClick={run(() => editor.deleteSelection())} />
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
