/**
 * Comments UI: pins on the board, the draft composer, thread popovers and the
 * comments panel. Pins are DOM nodes over the canvas; they are positioned
 * straight from the editor's frame callback so panning never re-renders React.
 * Board data is only ever rendered as React text or validated image data URLs.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CommentAuthor, CommentEntry, CommentThread } from "@open-board/schema";
import type { Editor } from "../engine/editor";
import type { LiveSync } from "../../sync/live";
import { initials } from "../../sync/presence";
import { CommentStore, localAuthorId, splitMentions, type ThreadView } from "../comments/store";
import { imageToDataUrl } from "../comments/image";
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
  const [panel, setPanel] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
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
    return [...s];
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
      const p = byId.current.get(el.dataset.pin!);
      if (!p) continue;
      const s = editor.pageToScreen(pinPos(p));
      el.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`;
      el.classList.toggle("is-flip", s.x > w - 400 - (panelRef.current ? 340 : 0));
    }
  }, [editor, pinPos]);
  useLayoutEffect(place);
  useEffect(() => editor.subscribeFrame(place), [editor, place]);

  const toast = useCallback((m: string) => editor.toast(m), [editor]);

  const focusThread = (t: ThreadView) => {
    setVisible(true);
    setDraft(null);
    editor.centerOn(pinPos(t));
    setOpenId(t.id);
  };

  const openCount = threads.filter((t) => !t.resolved).length;
  const listed = threads.filter((t) => (showResolved ? t.resolved : !t.resolved)).slice().reverse();

  return (
    <>
      <div className="ob-cmt-layer" ref={layer}>
        {shown.map((t) => {
          const first = t.comments[0]!;
          return (
            <div key={t.id} data-pin={t.id} className={`ob-cmt-anchor${t.id === openId ? " is-open" : ""}`}>
              <button
                className={`ob-cmt-pin${t.resolved ? " is-resolved" : ""}`}
                aria-label={`Comment by ${first.author.name}${t.comments.length > 1 ? `, ${t.comments.length - 1} replies` : ""}`}
                aria-expanded={t.id === openId}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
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
            <span className="ob-cmt-pin is-draft"><Avatar author={me} /></span>
            <div className="ob-island ob-cmt-card ob-cmt-draft" role="dialog" aria-label="New comment" onPointerDown={(e) => e.stopPropagation()}>
              <Composer
                placeholder="Comment or @mention"
                names={names}
                autoFocus
                onSend={(text, image) => {
                  const id = comments.createThread(draft, me, text, image);
                  setDraft(null);
                  if (id) setOpenId(id);
                }}
                onCancel={() => setDraft(null)}
                onError={toast}
              />
            </div>
          </div>
        )}
      </div>

      <button
        className="ob-island ob-cmt-toggle ob-btn"
        aria-pressed={panel}
        title="Comments"
        aria-label={`Comments${openCount ? `, ${openCount} open` : ""}`}
        onClick={() => setPanel((p) => !p)}
      >
        <Icon name="comment" />
        {openCount > 0 && <span className="ob-cmt-badge">{openCount > 99 ? "99+" : openCount}</span>}
      </button>

      {panel && (
        <aside className="ob-island ob-cmt-panel" aria-label="Comments">
          <div className="ob-cmt-head">
            <span className="ob-cmt-title">Comments</span>
            <button className="ob-cmt-icon" title="Close" aria-label="Close comments" onClick={() => setPanel(false)}>
              <Icon name="close" size={20} />
            </button>
          </div>
          <div className="ob-cmt-tabs" role="tablist">
            <button role="tab" aria-selected={!showResolved} onClick={() => setShowResolved(false)}>Open</button>
            <button role="tab" aria-selected={showResolved} onClick={() => setShowResolved(true)}>Resolved</button>
          </div>
          <label className="ob-cmt-check">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            Show comments on board <kbd>Shift+C</kbd>
          </label>
          <div className="ob-cmt-plist">
            {listed.length === 0 && (
              <p className="ob-cmt-empty">
                {showResolved ? "No resolved comments." : "No comments yet. Pick the comment tool (C) and click anywhere."}
              </p>
            )}
            {listed.map((t) => {
              const first = t.comments[0]!;
              return (
                <button key={t.id} className="ob-cmt-prow" onClick={() => focusThread(t)}>
                  <Avatar author={first.author} size={24} />
                  <span className="ob-cmt-pbody">
                    <span className="ob-cmt-meta">
                      <span className="ob-cmt-name">{first.author.name}</span>
                      <span className="ob-cmt-time">{timeAgo(first.createdAt)}</span>
                    </span>
                    <span className="ob-cmt-snip">{first.text || "Picture"}</span>
                    {t.comments.length > 1 && (
                      <span className="ob-cmt-replies">{t.comments.length - 1} {t.comments.length === 2 ? "reply" : "replies"}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}
    </>
  );
}
