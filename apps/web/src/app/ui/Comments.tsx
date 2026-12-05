/**
 * Comments UI: pins on the board, the draft composer, thread popovers and the
 * comments panel. Pins are DOM nodes over the canvas; they are positioned
 * straight from the editor's frame callback so panning never re-renders React.
 * Board data is only ever rendered as React text or validated image data URLs.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import type { CommentAuthor, CommentEntry, CommentThread } from "@open-board/schema";
import type { Editor } from "../engine/editor";
import type { LiveSync } from "../../sync/live";
import { initials } from "../../sync/presence";
import { CommentStore, MAX_MENTION_NAMES, localAuthorId, splitMentions, type ThreadView } from "../comments/store";
import { imageToDataUrl } from "../comments/image";
import { readIndex, requestOpenThread, saveBoard, takeOpenThread, type IndexedBoard } from "../comments/boardIndex";
import { Icon } from "./icons";
import { useUi } from "./useEditor";

type Pos = Pick<CommentThread, "x" | "y" | "anchor">;

const VISIBLE_KEY = "open-board:comments-visible";
const EMOJIS = [
  "👍", "👎", "❤️", "🎉", "😀", "😂", "😍", "🤔", "😮", "😢", "🙏", "👏",
  "🔥", "✅", "❌", "⭐", "💡", "🚀", "👀", "💯", "⚠️", "❓", "📌", "🙌",
];

function readVisible(): boolean {
  try {
    return localStorage.getItem(VISIBLE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function timeAgo(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function useThreads(store: CommentStore) {
  return useSyncExternalStore(store.subscribe, store.getThreads);
}

function useAuthor(live: LiveSync): CommentAuthor {
  const me = useSyncExternalStore(live.subscribe, () => live.getStatus().me);
  const id = useMemo(localAuthorId, []);
  return useMemo(() => ({ id, name: me.name, color: me.color }), [id, me.name, me.color]);
}

function Avatar({ author, size = 28 }: { author: Pick<CommentAuthor, "name" | "color">; size?: number }) {
  return (
    <span className="ob-cmt-avatar" style={{ background: author.color, width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {initials(author.name)}
    </span>
  );
}

function RichText({ text, names }: { text: string; names: readonly string[] }) {
  return (
    <>
      {splitMentions(text, names).map((part, i) =>
        part.mention ? <span key={i} className="ob-cmt-mention">{part.text}</span> : <span key={i}>{part.text}</span>,
      )}
    </>
  );
}

// ===================================================================
// Composer: text with @mentions, emoji and one picture
// ===================================================================
function Composer({
  placeholder, names, autoFocus, onSend, onCancel, onError,
}: {
  placeholder: string;
  names: readonly string[];
  autoFocus?: boolean;
  onSend(text: string, image: string | null): void;
  onCancel?(): void;
  onError(msg: string): void;
}) {
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) ta.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  // Grow with the text.
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(160, el.scrollHeight)}px`;
  }, [text]);

  const matches = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return [...new Set(names)].filter((n) => n.toLowerCase().startsWith(q) || n.toLowerCase().includes(` ${q}`)).slice(0, 6);
  }, [mention, names]);

  const findMention = (value: string, caret: number) => {
    const m = /(^|\s)@([^\s@]{0,32}(?: [^\s@]{0,32})?)$/.exec(value.slice(0, caret));
    setMention(m ? { start: caret - m[2]!.length - 1, query: m[2]! } : null);
    setActive(0);
  };

  // Caret to restore right after the next render (before more keys land).
  const caretAfter = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretAfter.current;
    if (at === null) return;
    caretAfter.current = null;
    ta.current?.focus();
    ta.current?.setSelectionRange(at, at);
  });

  const insertAtCaret = (s: string, replaceFrom?: number) => {
    const el = ta.current;
    const value = el?.value ?? text;
    const caret = el?.selectionStart ?? value.length;
    const from = replaceFrom ?? caret;
    caretAfter.current = from + s.length;
    setText(value.slice(0, from) + s + value.slice(caret));
  };

  const pickMention = (name: string) => {
    if (!mention) return;
    insertAtCaret(`@${name} `, mention.start);
    setMention(null);
  };

  const attach = async (f: Blob) => {
    try {
      setImage(await imageToDataUrl(f));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Can't use this picture.");
    }
  };

  const canSend = !!text.trim() || !!image;
  const send = () => {
    if (!canSend) return;
    onSend(text, image);
    setText("");
    setImage(null);
    setMention(null);
    setEmojiOpen(false);
  };

  return (
    <div className="ob-cmt-composer">
      {image && (
        <div className="ob-cmt-attach">
          <img src={image} alt="Attached picture" />
          <button className="ob-cmt-x" aria-label="Remove picture" onClick={() => setImage(null)}>×</button>
        </div>
      )}
      <div className="ob-cmt-row">
        <textarea
          ref={ta}
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label={placeholder}
          maxLength={4000}
          onChange={(e) => {
            setText(e.target.value);
            findMention(e.target.value, e.target.selectionStart);
          }}
          onPaste={(e) => {
            const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
            if (f) {
              e.preventDefault();
              void attach(f);
            }
          }}
          onKeyDown={(e) => {
            if (mention && matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pickMention(matches[active] ?? matches[0]!);
                return;
              }
            }
            if (e.key === "Escape") {
              e.preventDefault();
              if (mention) setMention(null);
              else if (emojiOpen) setEmojiOpen(false);
              else onCancel?.();
              return;
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="ob-cmt-icon" title="Add picture" aria-label="Add picture" onClick={() => file.current?.click()}>
          <Icon name="image" size={20} />
        </button>
        <button
          className="ob-cmt-icon" title="Add emoji" aria-label="Add emoji" aria-expanded={emojiOpen}
          onClick={() => setEmojiOpen((o) => !o)}
        >
          <Icon name="emoji" size={20} />
        </button>
        <button className="ob-cmt-send" aria-label="Send" title="Send · Enter" disabled={!canSend} onClick={send}>
          <Icon name="send" size={20} />
        </button>
      </div>
      {mention && matches.length > 0 && (
        <div className="ob-cmt-pop ob-cmt-mentions" role="listbox" aria-label="Mention someone">
          {matches.map((n, i) => (
            <button
              key={n} role="option" aria-selected={i === active} className="ob-cmt-opt"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickMention(n)}
            >
              @{n}
            </button>
          ))}
        </div>
      )}
      {emojiOpen && (
        <div className="ob-cmt-pop ob-cmt-emojis" role="group" aria-label="Emoji">
          {EMOJIS.map((em) => (
            <button key={em} className="ob-cmt-emoji" aria-label={em} onMouseDown={(e) => e.preventDefault()} onClick={() => insertAtCaret(em)}>
              {em}
            </button>
          ))}
        </div>
      )}
      <input
        ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void attach(f);
        }}
      />
    </div>
  );
}

// ===================================================================
// Thread popover
// ===================================================================
function CommentItem({
  c, me, names, onDelete,
}: { c: CommentEntry; me: CommentAuthor; names: readonly string[]; onDelete(): void }) {
  const [big, setBig] = useState(false);
  return (
    <div className="ob-cmt-item">
      <Avatar author={c.author} />
      <div className="ob-cmt-body">
        <div className="ob-cmt-meta">
          <span className="ob-cmt-name">{c.author.name}</span>
          <span className="ob-cmt-time" title={new Date(c.createdAt).toLocaleString()}>{timeAgo(c.createdAt)}</span>
          {c.author.id === me.id && (
            <button className="ob-cmt-link" onClick={onDelete} aria-label="Delete comment">Delete</button>
          )}
        </div>
        {c.text && <div className="ob-cmt-text"><RichText text={c.text} names={names} /></div>}
        {c.image && (
          <button className={`ob-cmt-img${big ? " is-big" : ""}`} onClick={() => setBig((b) => !b)} aria-label={big ? "Shrink picture" : "Enlarge picture"}>
            <img src={c.image} alt="" />
          </button>
        )}
      </div>
    </div>
  );
}

function ThreadCard({
  thread, me, names, comments, onClose, onError,
}: {
  thread: ThreadView;
  me: CommentAuthor;
  names: readonly string[];
  comments: CommentStore;
  onClose(): void;
  onError(msg: string): void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.comments.length]);
  return (
    <div className="ob-island ob-cmt-card" role="dialog" aria-label="Comment thread" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ob-cmt-head">
        <span className="ob-cmt-title">{thread.resolved ? "Resolved" : "Comment"}</span>
        <button
          className="ob-cmt-icon" aria-pressed={thread.resolved}
          title={thread.resolved ? "Reopen" : "Resolve"} aria-label={thread.resolved ? "Reopen thread" : "Resolve thread"}
          onClick={() => {
            comments.setResolved(thread.id, !thread.resolved);
            if (!thread.resolved) onClose();
          }}
        >
          <Icon name="check" size={20} />
        </button>
        {thread.author.id === me.id && (
          <button className="ob-cmt-icon" title="Delete thread" aria-label="Delete thread" onClick={() => comments.deleteThread(thread.id)}>
            <Icon name="trash" size={20} />
          </button>
        )}
        <button className="ob-cmt-icon" title="Close · Esc" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className="ob-cmt-list" ref={listRef}>
        {thread.comments.map((c) => (
          <CommentItem key={c.id} c={c} me={me} names={names} onDelete={() => comments.deleteComment(c.id)} />
        ))}
      </div>
      <Composer
        key={thread.id}
        placeholder="Reply or @mention"
        names={names}
        autoFocus
        onSend={(text, image) => comments.reply(thread.id, me, text, image)}
        onCancel={onClose}
        onError={onError}
      />
    </div>
  );
}

// ===================================================================
// Board layer
// ===================================================================
export function CommentsLayer({ editor, live, comments }: { editor: Editor; live: LiveSync; comments: CommentStore }) {
  const ui = useUi(editor);
  const threads = useThreads(comments);
  const me = useAuthor(live);
  const peers = useSyncExternalStore(live.subscribe, () => live.getStatus().peers);
  const [visible, setVisibleState] = useState(readVisible);
  const panel = ui.updatesOpen;
  const setPanel = useCallback((open: boolean) => editor.setUpdatesOpen(open), [editor]);
  const [filter, setFilter] = useState<Filter>("all");
  // Resolved pins show on the board only while browsing resolved comments.
  const showResolved = panel && filter === "resolved";
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Pos | null>(null);
  const layer = useRef<HTMLDivElement>(null);

  const setVisible = useCallback((v: boolean) => {
    setVisibleState(v);
    try {
      localStorage.setItem(VISIBLE_KEY, v ? "1" : "0");
    } catch {
      /* private mode */
    }
  }, []);

  const names = useMemo(() => {
    const s = new Set<string>([me.name, ...peers.map((p) => p.user.name)]);
    for (const t of threads) for (const c of t.comments) s.add(c.author.name);
    // You and the people here first; splitMentions only looks at this many.
    return [...s].slice(0, MAX_MENTION_NAMES);
  }, [me.name, peers, threads]);

  const pinPos = useCallback(
    (p: Pos) => (p.anchor && editor.commentAnchorPoint(p.anchor)) || { x: p.x, y: p.y },
    [editor],
  );

  // Picking the comment tool shows comments; leaving it drops an empty draft.
  useEffect(() => {
    if (ui.tool === "comment") setVisible(true);
    else setDraft(null);
  }, [ui.tool, setVisible]);

  useEffect(
    () =>
      editor.subscribeCommentShape((id) => {
        const s = editor.store.getShape(id);
        if (!s) return;
        const anchor = { id, nx: 1, ny: 0 };
        const p = editor.commentAnchorPoint(anchor) ?? { x: s.x, y: s.y };
        setVisible(true);
        setOpenId(null);
        setDraft({ x: p.x, y: p.y, anchor });
      }),
    [editor, setVisible],
  );

  useEffect(
    () =>
      editor.subscribeCommentPlace((p) => {
        setOpenId(null);
        setDraft(editor.commentAnchorAt(p));
      }),
    [editor],
  );

  // A click on the board closes the open thread.
  useEffect(() => {
    const el = editor.overlayCanvas;
    const on = () => {
      if (editor.tool !== "comment") setOpenId(null);
    };
    el.addEventListener("pointerdown", on);
    return () => el.removeEventListener("pointerdown", on);
  }, [editor]);

  // Shift+C shows or hides comments.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === "KeyC" && editor.isCanvasTarget(e.target)) {
        e.preventDefault();
        setVisibleState((v) => {
          const n = !v;
          try {
            localStorage.setItem(VISIBLE_KEY, n ? "1" : "0");
          } catch {
            /* private mode */
          }
          if (!n) setOpenId(null);
          editor.toast(n ? "Comments shown" : "Comments hidden");
          return n;
        });
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [editor]);

  const shown = useMemo(
    () => (visible ? threads.filter((t) => !t.resolved || showResolved || t.id === openId) : []),
    [visible, threads, showResolved, openId],
  );
  const open = openId ? threads.find((t) => t.id === openId) ?? null : null;
  useEffect(() => {
    if (openId && !open) setOpenId(null);
  }, [openId, open]);

  // A pin being dragged by its author: where it shows until release (not written yet).
  const dragRef = useRef<{ id: string; pos: Pos } | null>(null);
  // Pointer state for a pin drag; `moved` once past the click threshold.
  const pressRef = useRef<{ id: string; pointerId: number; startX: number; startY: number; grabX: number; grabY: number; moved: boolean } | null>(null);
  // Set after a drag so the click that follows the release doesn't toggle the thread.
  const suppressClick = useRef(false);

  // Position pins and cards on every frame, straight in the DOM.
  const byId = useRef(new Map<string, Pos>());
  byId.current = new Map<string, Pos>(shown.map((t) => [t.id, t]));
  if (draft) byId.current.set("draft", draft);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const place = useCallback(() => {
    const root = layer.current;
    if (!root) return;
    const w = root.clientWidth;
    for (const el of root.querySelectorAll<HTMLElement>("[data-pin]")) {
      const id = el.dataset.pin!;
      const drag = dragRef.current;
      const p = drag && drag.id === id ? drag.pos : byId.current.get(id);
      if (!p) continue;
      const s = editor.pageToScreen(pinPos(p));
      el.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`;
      el.classList.toggle("is-flip", s.x > w - 400 - (panelRef.current ? 340 : 0));
    }
  }, [editor, pinPos]);
  useLayoutEffect(place);
  useEffect(() => editor.subscribeFrame(place), [editor, place]);

  const toast = useCallback((m: string) => editor.toast(m), [editor]);

  // ---------- dragging your own pin ----------
  const DRAG_THRESHOLD = 4;
  const pinEl = (id: string) =>
    [...(layer.current?.querySelectorAll<HTMLElement>("[data-pin]") ?? [])].find((el) => el.dataset.pin === id)?.querySelector<HTMLElement>(".ob-cmt-pin") ?? null;
  const endDrag = useCallback(() => {
    const press = pressRef.current;
    pressRef.current = null;
    dragRef.current = null;
    if (press) pinEl(press.id)?.classList.remove("is-dragging");
    place();
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  const dragPage = (e: ReactPointerEvent, press: NonNullable<typeof pressRef.current>) => {
    const r = layer.current!.getBoundingClientRect();
    return editor.screenToPage({ x: e.clientX - r.left - press.grabX, y: e.clientY - r.top - press.grabY });
  };
  // `id` is a thread id, or "draft" for the unsent comment's pin (always yours).
  const onPinPointerDown = (e: ReactPointerEvent<HTMLElement>, id: string, pos: Pos, mine: boolean) => {
    e.stopPropagation();
    suppressClick.current = false;
    if (!mine || e.button !== 0 || !layer.current) return;
    // Grab offset: pointer relative to the pin's tip (its page position on screen).
    const r = layer.current.getBoundingClientRect();
    const tip = editor.pageToScreen(pinPos(pos));
    pressRef.current = {
      id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      grabX: e.clientX - r.left - tip.x, grabY: e.clientY - r.top - tip.y, moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPinPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    if (!press.moved) {
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD) return;
      press.moved = true;
      e.currentTarget.classList.add("is-dragging");
    }
    const p = dragPage(e, press);
    dragRef.current = { id: press.id, pos: { x: p.x, y: p.y, anchor: null } };
    place();
  };
  const onPinPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    if (press.moved) {
      suppressClick.current = true;
      // Re-anchor by drop target: onto a shape, or free on the board.
      const to = editor.commentAnchorAt(dragPage(e, press));
      if (press.id === "draft") setDraft(to);
      else comments.move(press.id, me.id, to);
    }
    endDrag();
  };
  // Escape cancels a drag in progress without writing.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const press = pressRef.current;
      if (e.key !== "Escape" || !press) return;
      if (press.moved) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick.current = true;
      }
      const el = pinEl(press.id);
      if (el?.hasPointerCapture(press.pointerId)) el.releasePointerCapture(press.pointerId);
      endDrag();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [endDrag]); // eslint-disable-line react-hooks/exhaustive-deps
  // The dragged thread went away (deleted or hidden): drop the drag.
  useEffect(() => {
    const press = pressRef.current;
    if (press && (press.id === "draft" ? !draft : !shown.some((t) => t.id === press.id))) endDrag();
  }, [shown, draft, endDrag]);

  const focusThread = (t: ThreadView) => {
    setVisible(true);
    setDraft(null);
    editor.centerOn(pinPos(t));
    setOpenId(t.id);
  };

  // Keep the local "Everywhere else" index up to date.
  const boardName = useSyncExternalStore((l) => editor.store.subscribeMeta(l), () => editor.store.getName());
  useEffect(() => {
    const t = window.setTimeout(() => saveBoard(editor.store.id, boardName, threads), 500);
    return () => window.clearTimeout(t);
  }, [editor, boardName, threads]);

  // Opened from another board's Updates list: jump to that thread once it loads.
  const pendingOpen = useRef<string | null>(takeOpenThread());
  useEffect(() => {
    const id = pendingOpen.current;
    const t = id ? threads.find((x) => x.id === id) : undefined;
    if (!t) return;
    pendingOpen.current = null;
    if (t.resolved) setFilter("all");
    focusThread(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const openCount = threads.filter((t) => !t.resolved).length;
  useEffect(() => editor.setOpenCommentCount(openCount), [editor, openCount]);

  return (
    <>
      <div className="ob-cmt-layer" ref={layer}>
        {shown.map((t) => {
          const first = t.comments[0]!;
          return (
            <div key={t.id} data-pin={t.id} className={`ob-cmt-anchor${t.id === openId ? " is-open" : ""}`}>
              <button
                className={`ob-cmt-pin${t.resolved ? " is-resolved" : ""}${t.author.id === me.id ? " is-mine" : ""}`}
                aria-label={`Comment by ${first.author.name}${t.comments.length > 1 ? `, ${t.comments.length - 1} replies` : ""}`}
                aria-expanded={t.id === openId}
                onPointerDown={(e) => onPinPointerDown(e, t.id, t, t.author.id === me.id)}
                onPointerMove={onPinPointerMove}
                onPointerUp={onPinPointerUp}
                onPointerCancel={endDrag}
                onLostPointerCapture={(e) => {
                  if (pressRef.current?.pointerId === e.pointerId) endDrag();
                }}
                onClick={(e) => {
                  // Only a pointer click (detail > 0) can follow a drag; keyboard
                  // activation (detail 0) always toggles and clears a stale flag.
                  const swallow = suppressClick.current && e.detail !== 0;
                  suppressClick.current = false;
                  if (swallow) return;
                  setDraft(null);
                  setOpenId(t.id === openId ? null : t.id);
                }}
              >
                <Avatar author={first.author} />
                {t.comments.length > 1 && <span className="ob-cmt-count">{t.comments.length}</span>}
              </button>
              {t.id === openId && (
                <ThreadCard thread={t} me={me} names={names} comments={comments} onClose={() => setOpenId(null)} onError={toast} />
              )}
            </div>
          );
        })}
        {draft && (
          <div data-pin="draft" className="ob-cmt-anchor is-open">
            <span
              className="ob-cmt-pin is-draft is-mine"
              onPointerDown={(e) => {
                e.preventDefault(); // keep focus in the composer while dragging
                onPinPointerDown(e, "draft", draft, true);
              }}
              onPointerMove={onPinPointerMove}
              onPointerUp={onPinPointerUp}
              onPointerCancel={endDrag}
              onLostPointerCapture={(e) => {
                if (pressRef.current?.pointerId === e.pointerId) endDrag();
              }}
            >
              <Avatar author={me} />
            </span>
            <div className="ob-island ob-cmt-card ob-cmt-draft" role="dialog" aria-label="New comment" onPointerDown={(e) => e.stopPropagation()}>
              <Composer
                placeholder="Comment or @mention"
                names={names}
                autoFocus
                onSend={(text, image) => {
                  const id = comments.createThread(draft, me, text, image);
                  if (!id) return toast("Couldn't add this comment.");
                  setDraft(null);
                  setOpenId(id);
                }}
                onCancel={() => setDraft(null)}
                onError={toast}
              />
            </div>
          </div>
        )}
      </div>

      {!editor.hasUpdatesButton && !panel && (
        <button
          className="ob-island ob-cmt-toggle ob-btn"
          aria-pressed={panel}
          title="Updates"
          aria-label={`Updates${openCount ? `, ${openCount} open comments` : ""}`}
          onClick={() => setPanel(!panel)}
        >
          <Icon name="comment" />
          {openCount > 0 && <span className="ob-cmt-badge">{openCount > 99 ? "99+" : openCount}</span>}
        </button>
      )}

      {panel && (
        <UpdatesPanel
          threads={threads}
          me={me}
          filter={filter}
          setFilter={setFilter}
          visible={visible}
          setVisible={setVisible}
          boardId={editor.store.id}
          onClose={() => setPanel(false)}
          onFocus={focusThread}
          onNewComment={() => editor.setTool("comment")}
        />
      )}
    </>
  );
}

// ===================================================================
// Updates sidebar
// ===================================================================
type Filter = "open" | "resolved" | "all" | "mine";
const FILTERS: Array<{ id: Filter; label: string; title: string }> = [
  { id: "all", label: "All updates", title: "All updates" },
  { id: "open", label: "Open comments", title: "Open" },
  { id: "resolved", label: "Resolved comments", title: "Resolved" },
  { id: "mine", label: "Mentions and my threads", title: "Mentions and mine" },
];

function mentions(text: string, name: string) {
  return text.toLowerCase().includes(`@${name.toLowerCase()}`);
}

function matchFilter(f: Filter, t: { resolved: boolean }, mine: () => boolean) {
  if (f === "open") return !t.resolved;
  if (f === "resolved") return t.resolved;
  if (f === "mine") return mine();
  return true;
}

function UpdatesPanel({
  threads, me, filter, setFilter, visible, setVisible, boardId, onClose, onFocus, onNewComment,
}: {
  threads: readonly ThreadView[];
  me: CommentAuthor;
  filter: Filter;
  setFilter(f: Filter): void;
  visible: boolean;
  setVisible(v: boolean): void;
  boardId: string;
  onClose(): void;
  onFocus(t: ThreadView): void;
  onNewComment(): void;
}) {
  const [tab, setTab] = useState<"here" | "elsewhere">("here");
  const [menu, setMenu] = useState<"filter" | "settings" | null>(null);
  const [others, setOthers] = useState<IndexedBoard[]>([]);
  useEffect(() => {
    if (tab === "elsewhere") setOthers(readIndex().filter((b) => b.boardId !== boardId));
  }, [tab, boardId]);

  const here = threads
    .filter((t) =>
      matchFilter(filter, t, () => t.comments.some((c) => c.author.id === me.id || mentions(c.text, me.name))),
    )
    .slice()
    .reverse();
  const elsewhere = others
    .map((b) => ({ ...b, threads: b.threads.filter((t) => matchFilter(filter, t, () => t.author.name === me.name || mentions(t.text, me.name))) }))
    .filter((b) => b.threads.length);

  const open = (b: IndexedBoard, threadId: string) => {
    requestOpenThread(threadId);
    location.hash = b.boardId;
  };

  return (
    <aside className="ob-island ob-cmt-panel" aria-label="Updates" onKeyDown={(e) => e.key === "Escape" && (menu ? setMenu(null) : onClose())}>
      <div className="ob-cmt-phead">
        <h2 className="ob-cmt-ptitle">Updates</h2>
        <button className="ob-cmt-icon" title="Close" aria-label="Close updates" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className="ob-cmt-tabs" role="tablist" aria-label="Where">
        <button role="tab" aria-selected={tab === "here"} onClick={() => setTab("here")}>In this board</button>
        <button role="tab" aria-selected={tab === "elsewhere"} onClick={() => setTab("elsewhere")}>Everywhere else</button>
      </div>
      <div className="ob-cmt-bar">
        <span className="ob-cmt-bar-title">{FILTERS.find((f) => f.id === filter)!.title}</span>
        <button className="ob-cmt-icon" title="New comment · C" aria-label="New comment" onClick={onNewComment}>
          <Icon name="comment-add" size={20} />
        </button>
        <div className="ob-cmt-menu-wrap">
          <button
            className="ob-cmt-icon" title="Filter" aria-label="Filter" aria-haspopup="menu" aria-expanded={menu === "filter"}
            aria-pressed={filter !== "all"}
            onClick={() => setMenu(menu === "filter" ? null : "filter")}
          >
            <Icon name="filter" size={20} />
          </button>
          {menu === "filter" && (
            <div className="ob-cmt-menu" role="menu" aria-label="Filter">
              {FILTERS.map((f) => (
                <button
                  key={f.id} role="menuitemradio" aria-checked={filter === f.id}
                  onClick={() => {
                    setFilter(f.id);
                    setMenu(null);
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="ob-cmt-menu-wrap">
          <button
            className="ob-cmt-icon" title="Settings" aria-label="Settings" aria-haspopup="true" aria-expanded={menu === "settings"}
            onClick={() => setMenu(menu === "settings" ? null : "settings")}
          >
            <Icon name="sliders" size={20} />
          </button>
          {menu === "settings" && (
            <div className="ob-cmt-menu" role="group" aria-label="Settings">
              <label className="ob-cmt-check">
                <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
                Show comments on board <kbd>Shift+C</kbd>
              </label>
            </div>
          )}
        </div>
      </div>

      <div className="ob-cmt-plist">
        {tab === "here" &&
          (here.length === 0 ? (
            <Empty
              title={threads.length ? "Nothing here" : "Start a discussion"}
              body={threads.length ? "No comments match this filter." : "Drop a comment anywhere on the board"}
            />
          ) : (
            here.map((t) => {
              const first = t.comments[0]!;
              return (
                <button key={t.id} className="ob-cmt-prow" onClick={() => onFocus(t)}>
                  <Avatar author={first.author} size={28} />
                  <span className="ob-cmt-pbody">
                    <span className="ob-cmt-meta">
                      <span className="ob-cmt-name">{first.author.name}</span>
                      <span className="ob-cmt-time">{timeAgo(t.comments[t.comments.length - 1]!.createdAt)}</span>
                      {t.resolved && <span className="ob-cmt-tag">Resolved</span>}
                    </span>
                    <span className="ob-cmt-snip">{first.text || "Picture"}</span>
                    {t.comments.length > 1 && (
                      <span className="ob-cmt-replies">{t.comments.length - 1} {t.comments.length === 2 ? "reply" : "replies"}</span>
                    )}
                  </span>
                </button>
              );
            })
          ))}
        {tab === "elsewhere" &&
          (elsewhere.length === 0 ? (
            <Empty title="All quiet" body="Comments on other boards you open in this browser show up here." />
          ) : (
            elsewhere.map((b) => (
              <section key={b.boardId} className="ob-cmt-board">
                <h3>{b.name || "Untitled board"}</h3>
                {b.threads.map((t) => (
                  <button key={t.id} className="ob-cmt-prow" onClick={() => open(b, t.id)}>
                    <Avatar author={t.author} size={28} />
                    <span className="ob-cmt-pbody">
                      <span className="ob-cmt-meta">
                        <span className="ob-cmt-name">{t.author.name}</span>
                        <span className="ob-cmt-time">{timeAgo(t.createdAt)}</span>
                        {t.resolved && <span className="ob-cmt-tag">Resolved</span>}
                      </span>
                      <span className="ob-cmt-snip">{t.text}</span>
                      {t.replies > 0 && <span className="ob-cmt-replies">{t.replies} {t.replies === 1 ? "reply" : "replies"}</span>}
                    </span>
                  </button>
                ))}
              </section>
            ))
          ))}
      </div>
    </aside>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="ob-cmt-empty">
      <p className="ob-cmt-empty-title">{title}</p>
      <p>{body}</p>
    </div>
  );
}
