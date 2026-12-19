/**
 * HTML controls over activity cards (plan 01, 3.3). Real buttons in DOM order after the
 * canvas; positioned per camera change by writing style.transform through refs (no
 * React render per frame). At most 12 bars, the selected card first; hidden under
 * 220 screen px wide and during a drag.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { getKind, type StoredDef } from "@open-board/schema/engage";
import { editorKinds } from "../../../engage/kinds/editor";
import type { Editor } from "../../engine/editor";
import { activityDescription, activityModel, NO_ENGAGE } from "../../engine/activityCard";
import { downloadBlob, safeFileName } from "../../engine/file";
import type { EngageActivityView, EngageHostApi } from "../../../engage/hostTypes";
import { MenuList, type MenuItem } from "../MenuList";
import { useDismiss } from "../collab/useSession";
import { ConfirmDialog, type ConfirmRequest } from "./Confirm";
import { answersText, useEngage } from "./useEngage";
import { useNotReady } from "./notReady";
import { useUi } from "../useEditor";

export const MAX_OVERLAYS = 12;
export const MIN_OVERLAY_WIDTH = 220;
/** Least time between two answer-count announcements per card. */
const ANNOUNCE_MS = 5000;

export interface ActivityOverlayProps {
  editor: Editor;
  host: EngageHostApi;
  /** This user's key (BoardSession.key): the session starter sees "Answer here" only with presenterCanAnswer. */
  meKey: string;
  onEdit(id: string): void;
  onAnswer(): void;
  /** Open the kind's manage panel (Q&A "Questions"). */
  onManage?(id: string): void;
  /** Start pressed with no live session: the host starts one; the app opens the Engage panel. */
  onSessionStarted?(): void;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Screen box of an activity card, or null. */
function cardBox(editor: Editor, id: string): Box | null {
  const s = editor.store.getShape(id);
  if (!s || s.type !== "activity") return null;
  const a = editor.pageToScreen({ x: s.x, y: s.y });
  const z = editor.camera.z;
  return { x: a.x, y: a.y, w: s.props.w * z, h: s.props.h * z };
}

/** Cards that get a bar now: on screen, wide enough; selected first; at most 12. */
export function pickOverlays(editor: Editor, ids: readonly string[]): string[] {
  const vw = editor.width;
  const vh = editor.height;
  const sel = editor.selection;
  const ok = (id: string) => {
    const b = cardBox(editor, id);
    return !!b && b.w >= MIN_OVERLAY_WIDTH && b.x + b.w > 0 && b.y + b.h > 0 && b.x < vw && b.y < vh;
  };
  const visible = ids.filter(ok);
  visible.sort((a, b) => Number(sel.has(b)) - Number(sel.has(a)));
  return visible.slice(0, MAX_OVERLAYS);
}

export function ActivityOverlay(props: ActivityOverlayProps) {
  const { editor, host } = props;
  const view = useEngage(host);
  const [shown, setShown] = useState<string[]>([]);
  const refs = useRef(new Map<string, HTMLDivElement>());
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [review, setReview] = useState<{ id: string; kind: string } | null>(null);
  const ids = view.activities.map((a) => a.id);
  const idsKey = ids.join("|");

  const place = useCallback(() => {
    const next = pickOverlays(editor, idsKey ? idsKey.split("|") : []);
    setShown((cur) => (cur.join("|") === next.join("|") ? cur : next));
    const hide = editor.isInteracting;
    for (const [id, el] of refs.current) {
      const b = cardBox(editor, id);
      if (!b || hide) {
        el.style.visibility = "hidden";
        continue;
      }
      el.style.visibility = "visible";
      el.style.width = `${Math.round(b.w)}px`;
      el.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y + b.h)}px) translateY(-100%)`;
    }
  }, [editor, idsKey]);

  useLayoutEffect(place);
  useEffect(() => {
    const offs = [editor.subscribeCamera(place), editor.subscribeFrame(place), editor.subscribeUi(place)];
    return () => offs.forEach((o) => o());
  }, [editor, place]);

  const byId = new Map(view.activities.map((a) => [a.id, a]));
  const starter = !!view.link && view.link.by.key === props.meKey;
  const liveSession = view.link?.sessionId ?? null;

  return (
    <div className="ob-engage-overlays">
      {shown.map((id) => {
        const a = byId.get(id);
        if (!a) return null;
        return (
          <div
            key={id}
            className="ob-engage-bar-wrap"
            style={{ visibility: "hidden" }}
            ref={(el) => {
              if (el) refs.current.set(id, el);
              else refs.current.delete(id);
            }}
          >
            <CardBar
              a={a}
              {...props}
              canAnswer={!!view.link && (!starter || a.presenterCanAnswer)}
              hasSession={!!liveSession}
              ask={setConfirm}
              hosting={view.hosting}
              otherOpen={getKind(a.kind)?.background ? view.activities.some((o) => o.id !== a.id && o.kind === a.kind && o.state === "open") : false}
              openReview={setReview}
            />
          </div>
        );
      })}
      <PinStatus editor={editor} />
      {confirm && <ConfirmDialog req={confirm} onClose={() => setConfirm(null)} />}
      {review && <ReviewDialog {...review} editor={editor} host={host} onClose={() => setReview(null)} />}
    </div>
  );
}

interface CardBarProps extends ActivityOverlayProps {
  a: EngageActivityView;
  canAnswer: boolean;
  hasSession: boolean;
  ask(r: ConfirmRequest): void;
  /** Another open activity of this background kind (one open Q&A per session). */
  otherOpen: boolean;
  /** This tab runs the session (kind bar actions write the live engage doc). */
  hosting: boolean;
  openReview(r: { id: string; kind: string }): void;
}

/** The kind's own review dialog (registry `Review`), e.g. open-ended answers. */
function ReviewDialog({ id, kind, editor, host, onClose }: { id: string; kind: string; editor: Editor; host: EngageHostApi; onClose(): void }) {
  const ui = editorKinds.get(kind);
  if (!ui?.Review) return null;
  return <ui.Review editor={editor} host={host} shapeId={id} onClose={onClose} />;
}

/** The card's hidden description (what the canvas shows, as text), or "". */
function description(editor: Editor, id: string): string {
  const s = editor.store.getShape(id);
  if (s?.type !== "activity") return "";
  try {
    return activityDescription(activityModel(s, editor.engageCard ?? NO_ENGAGE));
  } catch {
    return "";
  }
}

function CardBar({ a, editor, host, onEdit, onAnswer, onManage, onSessionStarted, canAnswer, hasSession, ask, otherOpen, hosting, openReview }: CardBarProps) {
  const descId = useId();
  const title = a.title;
  const editing = useNotReady(a.id);
  const toast = (m: string) => editor.toast(m);
  const doStart = () => {
    const fresh = !hasSession;
    host.start(a.id).then(
      () => {
        if (fresh) onSessionStarted?.();
      },
      () => toast("Couldn't start the activity."),
    );
  };
  const start = () => {
    if (otherOpen) {
      ask({ message: `Another ${getKind(a.kind)?.label ?? "activity"} is open. Close it and open this one?`, confirm: "Close and open", onConfirm: doStart });
    } else if (a.oldSession) {
      ask({ message: "Start again? The current results on this card are cleared.", confirm: "Start and clear", onConfirm: doStart });
    } else doStart();
  };
  const reset = () => ask({ message: "Clear all answers? This cannot be undone.", confirm: "Clear answers", danger: true, onConfirm: () => host.reset(a.id) });
  const csv = () => {
    const text = host.csv(a.id);
    if (!text) return toast("Nothing to export yet.");
    downloadBlob(new Blob([text], { type: "text/csv;charset=utf-8" }), `${safeFileName(title, "activity")}.csv`);
  };
  const stickies = () => {
    const r = host.exportStickies(a.id);
    if (!r) return toast("Nothing to export yet.");
    editor.setSelection([r.frameId]);
  };
  const edit = () => onEdit(a.id);
  const kindDef = getKind(a.kind);
  const no = (c: "reset" | "hide" | "reopen") => !!kindDef?.noControls?.includes(c);
  const notReady = a.notReady ?? editing;
  // Kinds that can't reopen (quiz) run again from scratch: clear answers, then start.
  const runAgain = () =>
    ask({
      message: "Run it again? All answers and points of this run are cleared.",
      confirm: "Clear and start",
      danger: true,
      onConfirm: () => {
        host.reset(a.id);
        doStart();
      },
    });
  // Pin on image: the board def holds the reveal flag (any state once started; phones get the areas).
  const pinDef = a.kind === "pin" ? (editor.store.getShape(a.id)?.props as { def?: { correct?: unknown[]; revealCorrect?: boolean } } | undefined)?.def : undefined;
  const pinAreas = !!pinDef?.correct?.length;
  const canReveal = pinDef
    ? a.state !== "draft" && pinAreas && !pinDef.revealCorrect
    : a.state === "closed" && !!getKind(a.kind)?.toPublic && !a.results?.revealed;
  const hidePinArea = () => {
    const s = editor.store.getShape(a.id);
    if (s?.type !== "activity") return;
    const def: StoredDef = { ...(s.props.def as StoredDef), revealCorrect: false };
    editor.store.update(a.id, { props: { def } });
  };

  const items: MenuItem[] = [];
  if (a.state === "draft") {
    items.push(
      { kind: "action", label: "Edit", onSelect: edit },
      { kind: "action", label: "Duplicate", onSelect: () => (editor.setSelection([a.id]), editor.duplicate()) },
      { kind: "action", label: "Delete", onSelect: () => editor.deleteShapes([a.id]) },
    );
  } else if (a.state === "open") {
    if (canAnswer) items.push({ kind: "action", label: "Answer here", onSelect: onAnswer });
    items.push({ kind: "action", label: "Download CSV", onSelect: csv });
  } else {
    items.push(
      { kind: "action", label: "Edit", onSelect: edit },
      ...(no("reset") ? [] : [{ kind: "action" as const, label: "Reset", onSelect: reset }]),
      { kind: "action", label: "Export to stickies", onSelect: stickies },
      { kind: "action", label: "Download CSV", onSelect: csv },
    );
    if (canAnswer) items.push({ kind: "action", label: "Answer here", disabled: true, onSelect: () => {} });
  }

  const reviewUi = editorKinds.get(a.kind);
  if (a.state !== "draft" && reviewUi?.Review) {
    items.unshift({ kind: "action", label: reviewUi.reviewLabel ?? "Review", onSelect: () => openReview({ id: a.id, kind: a.kind }) });
  }

  const unknown = !a.known;
  const manage = editorKinds.get(a.kind);
  const bar = hosting && a.known && a.state !== "draft" ? manage?.barAction : undefined;
  let barOk = false;
  try {
    barOk = !!bar?.enabled(a.results?.data ?? null);
  } catch {
    barOk = false;
  }
  const runBar = () => {
    if (!bar) return;
    try {
      host.kindOp(a.id, bar.payload);
    } catch {
      toast(`Couldn't do "${bar.label}".`);
    }
  };
  let badge = 0;
  try {
    badge = manage?.manageBadge?.(a.results?.data ?? null) ?? 0;
  } catch {
    badge = 0;
  }
  return (
    <div className="ob-engage-bar" role="group" aria-label={`Activity: ${title}`} aria-describedby={descId} onPointerDown={(e) => e.stopPropagation()}>
      <span id={descId} className="ob-engage-sr">{description(editor, a.id)}</span>
      {a.state === "draft" && (
        <>
          <button
            className="ob-pill ob-pill-sm ob-pill-primary"
            aria-label={`Start activity: ${title}`}
            title={notReady ?? undefined}
            disabled={!title || unknown || !!notReady}
            onClick={start}
          >
            Start
          </button>
          <button className="ob-pill ob-pill-sm" aria-label={`Edit activity: ${title}`} onClick={edit}>Edit</button>
        </>
      )}
      {a.state === "open" && (
        <button className="ob-pill ob-pill-sm ob-pill-primary" aria-label={`Stop activity: ${title}`} onClick={() => host.stop(a.id)}>Stop</button>
      )}
      {a.state === "closed" && !no("reopen") && (
        <button
          className="ob-pill ob-pill-sm ob-pill-primary"
          aria-label={`Reopen activity: ${title}`}
          title={notReady ?? undefined}
          disabled={!title || unknown || !!notReady}
          onClick={start}
        >
          Reopen
        </button>
      )}
      {a.state === "closed" && no("reopen") && !canReveal && (
        <button
          className="ob-pill ob-pill-sm ob-pill-primary"
          aria-label={`Run again: ${title}`}
          title={notReady ?? undefined}
          disabled={!title || unknown || !!notReady}
          onClick={a.oldSession ? start : runAgain}
        >
          Run again
        </button>
      )}
      {a.state !== "draft" && !no("hide") && (
        <button
          className="ob-pill ob-pill-sm"
          aria-pressed={a.hidden}
          aria-label={`${a.hidden ? "Show results" : "Hide results"}: ${title}`}
          onClick={() => host.setHidden(a.id, !a.hidden)}
        >
          {a.hidden ? "Show results" : "Hide results"}
        </button>
      )}
      {manage?.Manage && manage.manageLabel && a.state !== "draft" && onManage && (
        <button className="ob-pill ob-pill-sm" aria-label={`${manage.manageLabel}: ${title}`} onClick={() => onManage(a.id)}>
          {manage.manageLabel}
          {badge > 0 && <span className="ob-engage-badge" aria-label={`, ${badge} waiting`}>{badge}</span>}
        </button>
      )}
      {bar && (
        <button className="ob-pill ob-pill-sm" aria-label={`${bar.label}: ${title}`} disabled={!barOk} onClick={runBar}>
          {bar.label}
        </button>
      )}
      {canReveal && (
        <button
          className="ob-pill ob-pill-sm"
          aria-label={pinDef ? `Reveal correct area${a.state === "open" ? " (participants will see it)" : ""}: ${title}` : `Reveal answers: ${title}`}
          onClick={() => host.reveal(a.id)}
        >
          Reveal
        </button>
      )}
      {pinDef && pinAreas && pinDef.revealCorrect && a.state !== "draft" && (
        <button className="ob-pill ob-pill-sm" aria-label={`Hide correct area: ${title}`} onClick={hidePinArea}>Hide area</button>
      )}
      <MoreMenu title={title} items={items} />
      {a.state === "open" && <AnswersStatus n={a.respondents} />}
    </div>
  );
}

function MoreMenu({ title, items }: { title: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  return (
    <div className="ob-pop-wrap ob-engage-more" ref={ref}>
      <button className="ob-pill ob-pill-sm" aria-haspopup="menu" aria-expanded={open} aria-label={`More: ${title}`} onClick={() => setOpen(!open)}>
        More
      </button>
      {open && <MenuList items={items} onClose={close} label={`More: ${title}`} className="ob-engage-menu" autoFocus />}
    </div>
  );
}

/** Visually hidden: says which item is pinned on a card (keys 1-9 / 0 or a tap; plan 07 3.2). */
function PinStatus({ editor }: { editor: Editor }) {
  const pin = useUi(editor).cardPin;
  return (
    <span className="ob-sr-only" role="status">
      {pin ? `Pinned ${pin.label}. Esc clears.` : ""}
    </span>
  );
}

/** Visually hidden live counter: announces "N answers" at most every 5 s. */
function AnswersStatus({ n }: { n: number }) {
  const [said, setSaid] = useState(n);
  const last = useRef(0);
  useEffect(() => {
    if (n === said) return;
    const wait = Math.max(0, last.current + ANNOUNCE_MS - Date.now());
    const id = window.setTimeout(() => {
      last.current = Date.now();
      setSaid(n);
    }, wait);
    return () => clearTimeout(id);
  }, [n, said]);
  return (
    <span className="ob-engage-sr" role="status">
      {answersText(said)}
    </span>
  );
}
