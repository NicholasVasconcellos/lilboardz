/** Comment, lock and the overflow menu (arrange, duplicate, delete). */
import { useMemo, useState } from "react";
import { MAX_COMMENTS, parseComments, randomId, type Comment } from "@open-board/schema";
import { loadUser } from "../../../../sync/presence";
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
          <hr className="ob-cb-hr" />
          <MenuItem label="Delete" shortcut="Del" danger icon={<Icon name="trash" size={18} />} onClick={run(() => editor.deleteSelection())} />
        </div>
      </Popover>
    </BarGroup>
  );
}

function CommentButton({ editor, sel }: SectionProps) {
  const shape = editor.selectedShapes()[0];
  const comments = useMemo(() => (shape ? parseComments(shape.meta) : []), [shape, sel.comments]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState("");
  if (!shape) return null;
  const add = () => {
    const text = draft.trim().slice(0, 2000);
    if (!text) return;
    if (comments.length >= MAX_COMMENTS) return editor.toast("This item has too many comments.");
    const c: Comment = { id: randomId(), text, author: loadUser().name, at: Date.now() };
    editor.setComments(shape.id, [...comments, c]);
    setDraft("");
  };
  return (
    <Popover
      id="comment"
      label={comments.length ? `Comments (${comments.length})` : "Add comment"}
      button={
        <span className="ob-cb-badge-wrap">
          <CbIcon name="comment" />
          {comments.length > 0 && <span className="ob-cb-badge">{comments.length > 99 ? "99+" : comments.length}</span>}
        </span>
      }
      width={300}
    >
      {comments.length > 0 && (
        <ul className="ob-cb-comments">
          {comments.map((c) => (
            <li key={c.id}>
              <div className="ob-cb-comment-head">
                <strong>{c.author || "Someone"}</strong>
                <time dateTime={new Date(c.at).toISOString()}>{formatTime(c.at)}</time>
                <button
                  type="button"
                  className="ob-cb-x"
                  aria-label="Delete comment"
                  title="Delete comment"
                  onClick={() => editor.setComments(shape.id, comments.filter((x) => x.id !== c.id))}
                >
                  ×
                </button>
              </div>
              <p>{c.text}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        className="ob-cb-form"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <textarea
          className="ob-input ob-cb-textarea"
          aria-label="Comment"
          placeholder="Add a comment"
          maxLength={2000}
          rows={2}
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              add();
            }
          }}
        />
        <div className="ob-cb-actions">
          <button type="submit" className="ob-pill ob-pill-primary ob-cb-small" disabled={!draft.trim()}>Comment</button>
        </div>
      </form>
    </Popover>
  );
}

function formatTime(at: number): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
}
