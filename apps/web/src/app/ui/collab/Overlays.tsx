/** Session overlays: timer, voting and poll chips, private-mode banner, presentation bars, reactions. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CELEBRATE, type Reaction } from "@open-board/schema/collab";
import type { Editor } from "../../engine/editor";
import type { BoardSession } from "../../../sync/session";
import { Icon } from "../icons";
import { useUi } from "../useEditor";
import { chime, useSession } from "./useSession";
import { PollCountdown, RecClock, TimerReadout, PRESENT_KEYS } from "./CollabBar";
import { reactionName, shapeLabel } from "./labels";
import { beginRecording } from "./RecordingBar";
import { recordingSupported, type ScreenRecorder } from "./recorder";
import { canvasPng, captureFileName, readSound, writeSound } from "./capture";
import { downloadBlob } from "../../engine/file";
import type { EngageHostApi } from "../../../engage/hostTypes";
import { useEngage, useEngageUi, type EngageCtx } from "../engage/useEngage";
import { ActivityOverlay } from "../engage/ActivityOverlay";
import { ActivityEditor } from "../engage/ActivityEditor";
import { JoinFullscreen } from "../engage/JoinFullscreen";
import { SidePanel } from "./CollabBar";
import { parseDef } from "@open-board/schema/engage";
import { editorKinds } from "../../../engage/kinds/editor";

/** "Answer here" panel: its own chunk (join page components). */
const ParticipantPanel = lazy(() => import("../engage/ParticipantPanel"));

export function SessionOverlays({ editor, session, recorder, engage }: { editor: Editor; session: BoardSession; recorder: ScreenRecorder; engage?: EngageCtx | null }) {
  const view = useSession(session);
  usePresentShortcut(session, editor);
  useTimerAlarm(session, editor);
  useEffect(() => {
    document.documentElement.classList.toggle("ob-presenting", view.presenting);
    return () => document.documentElement.classList.remove("ob-presenting");
  }, [view.presenting]);
  return (
    <>
      <div className="ob-center-stack">
        {view.timer && view.panel !== "timer" && (
          <div className="ob-chip ob-timer-chip" role="group" aria-label="Timer">
            <Icon name="timer" size={18} />
            <TimerReadout session={session} />
            {view.timer.endsAt === null ? (
              <button className="ob-chip-btn" aria-label="Resume timer" onClick={() => session.collab.resumeTimer()}>
                <Icon name="play" size={14} />
              </button>
            ) : (
              <button className="ob-chip-btn" aria-label="Pause timer" onClick={() => session.collab.pauseTimer()}>
                <Icon name="pause" size={14} />
              </button>
            )}
            <button className="ob-chip-btn" aria-label="Stop timer" onClick={() => session.collab.stopTimer()}>
              <Icon name="close" size={14} />
            </button>
            <ExpandButton label="Open timer" kind="timer" onClick={() => session.setPanel("timer")} />
          </div>
        )}
        {view.vote?.status === "open" && <VoteChip editor={editor} session={session} />}
        {view.poll && view.panel !== "poll" && <PollChip session={session} />}
        {view.privateMode && (
          <div className="ob-chip ob-private-chip" role="status">
            <Icon name="eyeoff" size={18} />
            <span>Private mode: others' new items are hidden</span>
            <button className="ob-chip-text" onClick={() => session.collab.revealPrivate()}>Reveal</button>
          </div>
        )}
        {view.presentation && !view.presenting && <ViewerChip session={session} />}
      </div>
      {view.presenting && (
        <PresenterBar session={session} editor={editor} recorder={recorder} onJoin={engage ? () => engage.ui.set({ join: true }) : undefined} engage={engage?.host} />
      )}
      {engage && <EngageLayer editor={editor} session={session} engage={engage} />}
      <ReactionsLayer session={session} engage={engage?.host} />
    </>
  );
}

function VoteChip({ editor, session }: { editor: Editor; session: BoardSession }) {
  const view = useSession(session);
  useUi(editor); // re-render on selection change
  const v = view.vote!;
  const mine = session.collab.ballot(session.key);
  const left = v.votesPerPerson - mine.length;
  const sel = [...editor.selection];
  const add = () => {
    const room = Math.max(0, left);
    const pick = sel.slice(0, room);
    if (!pick.length) return editor.toast(left ? "Select items to vote for." : "No votes left. Remove one first.");
    if (!session.setBallot([...mine, ...pick])) return editor.toast("Couldn't add that vote.");
    editor.toast(`Voted for ${pick.length === 1 ? shapeLabel(editor.store.getShape(pick[0]!)!) : `${pick.length} items`}`);
  };
  return (
    <div className="ob-chip ob-vote-chip" role="group" aria-label="Voting">
      <Icon name="vote" size={18} />
      <span className="ob-chip-title">{v.title}</span>
      <span className="ob-chip-muted">{left} of {v.votesPerPerson} left</span>
      <button className="ob-chip-text ob-chip-primary" onClick={add} disabled={!sel.length || left <= 0}>
        Vote{sel.length > 1 ? ` (${Math.min(sel.length, left)})` : ""}
      </button>
      {mine.length > 0 && (
        <button className="ob-chip-text" onClick={() => session.setBallot(mine.slice(0, -1))}>Undo vote</button>
      )}
      <ExpandButton label="Open voting" kind="vote" onClick={() => session.setPanel("vote")} />
    </div>
  );
}

function PollChip({ session }: { session: BoardSession }) {
  const view = useSession(session);
  const p = view.poll!;
  const voted = session.collab.pollBallot(session.key) !== null;
  return (
    <div className="ob-chip ob-poll-chip" role="group" aria-label="Poll">
      <Icon name="poll" size={18} />
      <span className="ob-chip-title">{p.question}</span>
      <PollCountdown poll={p} />
      {voted && (
        <span className="ob-chip-muted ob-chip-voted">
          <Icon name="check" size={14} /> Voted
        </span>
      )}
      <ExpandButton label="Open poll" kind="poll" onClick={() => session.setPanel("poll")} />
    </div>
  );
}

/** Opens the chip's side panel; minimizing the panel puts focus back here. */
function ExpandButton({ label, kind, onClick }: { label: string; kind: "timer" | "vote" | "poll"; onClick: () => void }) {
  return (
    <button className="ob-chip-btn" aria-label={label} title={label} data-chip-expand={kind} onClick={onClick}>
      <Icon name="expand" size={14} />
    </button>
  );
}

function ViewerChip({ session }: { session: BoardSession }) {
  const view = useSession(session);
  const p = view.presentation!;
  const slides = session.slides();
  const i = session.slideIndex();
  return (
    <div className="ob-chip ob-present-chip" role="status" style={{ borderColor: p.by.color }}>
      <Icon name="play" size={16} />
      <span>
        {p.by.name}
        {p.by.isAgent ? " (AI)" : ""} is presenting{i >= 0 ? ` · ${i + 1} / ${slides.length}` : ""}
      </span>
      {view.presentDetached ? (
        <button className="ob-chip-text ob-chip-primary" onClick={() => session.rejoin()}>Follow</button>
      ) : (
        <span className="ob-chip-muted">Move to look around</span>
      )}
      <button className="ob-chip-text" title="End the presentation for everyone" onClick={() => session.stopPresenting()}>End</button>
    </div>
  );
}

export function PresenterBar({ session, editor, recorder, onJoin, engage }: {
  session: BoardSession; editor: Editor; recorder: ScreenRecorder;
  /** Opens the full-screen join view (shown while an engage session link exists). */
  onJoin?: () => void;
  engage?: EngageHostApi;
}) {
  useSession(session);
  const slides = session.slides();
  const i = session.slideIndex();
  const frame = i >= 0 ? slides[i] : null;
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  return (
    <div className="ob-island ob-presenter" role="toolbar" aria-label="Presentation">
      <button className="ob-btn" aria-label="Previous slide" disabled={i <= 0} onClick={() => session.step(-1)}>
        <Icon name="left" />
      </button>
      <span className="ob-presenter-label">
        {slides.length ? `${i + 1} / ${slides.length}` : "Whole board"}
        {frame?.props.name ? ` · ${frame.props.name}` : ""}
      </span>
      <button className="ob-btn" aria-label="Next slide" disabled={i >= slides.length - 1} onClick={() => session.step(1)}>
        <Icon name="right" />
      </button>
      <span className="ob-sep" />
      {document.fullscreenEnabled && (
        <button
          className="ob-btn"
          aria-label={full ? "Exit full screen" : "Full screen"}
          aria-pressed={full}
          onClick={() => (full ? void document.exitFullscreen() : void document.documentElement.requestFullscreen().catch(() => {}))}
        >
          <Icon name="fullscreen" />
        </button>
      )}
      <CaptureControls editor={editor} recorder={recorder} />
      {onJoin && engage && <JoinButton host={engage} onJoin={onJoin} />}
      <span className="ob-sep" />
      <button className="ob-pill ob-pill-sm" onClick={() => session.stopPresenting()} title={`Stop presenting · ${PRESENT_KEYS} or Esc`}>
        Stop presenting
      </button>
    </div>
  );
}

/** "Join" in the presenter bar: opens the full-screen join view while a session link exists. */
function JoinButton({ host, onJoin }: { host: EngageHostApi; onJoin: () => void }) {
  const view = useEngage(host);
  if (!view.link) return null;
  return (
    <button className="ob-pill ob-pill-sm ob-engage-join-btn" title="Show the join screen" onClick={onJoin}>Join</button>
  );
}

/** Engage overlays: card controls, the activity editor, the full-screen join view, "Answer here". */
function EngageLayer({ editor, session, engage }: { editor: Editor; session: BoardSession; engage: EngageCtx }) {
  const { host, ui } = engage;
  const view = useEngage(host);
  const st = useEngageUi(ui);
  const panel = useSession(session).panel;
  // A session side panel takes the same spot: opening one closes the editor and the answer panel.
  useEffect(() => {
    if (panel) ui.set({ editing: null, answering: false, managing: null });
  }, [panel, ui]);
  const openEditor = useCallback(
    (id: string) => {
      session.setPanel(null);
      ui.set({ editing: id, answering: false, managing: null });
    },
    [session, ui],
  );
  // Double click: draft or closed card opens the editor; open card explains why not (3.2).
  useEffect(
    () =>
      editor.subscribeActivityEdit((id) => openEditor(id)),
    [editor, openEditor],
  );
  const closeEditor = useCallback(() => ui.set({ editing: null }), [ui]);
  const closeAnswer = useCallback(() => ui.set({ answering: false }), [ui]);
  const closeJoin = useCallback(() => ui.set({ join: false }), [ui]);
  const me = session.me();
  return (
    <>
      <ActivityOverlay
        editor={editor}
        host={host}
        meKey={session.key}
        onEdit={openEditor}
        onAnswer={() => {
          session.setPanel(null);
          ui.set({ answering: true, editing: null, managing: null });
        }}
        onSessionStarted={() => session.setPanel("engage")}
        onManage={(id) => {
          session.setPanel(null);
          ui.set({ managing: id, editing: null, answering: false });
        }}
      />
      {st.managing && <ManagePanel editor={editor} host={host} id={st.managing} meKey={session.key} me={me} onClose={() => ui.set({ managing: null })} />}
      {st.editing && (
        <SidePanel title="Edit activity" onClose={closeEditor} wide>
          <ActivityEditor editor={editor} host={host} id={st.editing} onClose={closeEditor} />
        </SidePanel>
      )}
      {st.answering && view.link && (
        <Suspense fallback={null}>
          <ParticipantPanel engageId={view.link.engageId} userName={me.name} userColor={me.color} onClose={closeAnswer} />
        </Suspense>
      )}
      {st.join && <JoinFullscreen host={host} toast={(m) => editor.toast(m)} onClose={closeJoin} />}
    </>
  );
}

/** A kind's manage side panel (Q&A "Questions") for one activity card. */
function ManagePanel({ editor, host, id, meKey, me, onClose }: { editor: Editor; host: EngageHostApi; id: string; meKey: string; me: { name: string; color: string }; onClose(): void }) {
  const shape = useSyncExternalStore(
    (l) => editor.store.subscribe(l),
    () => editor.store.getShape(id),
  );
  const def = shape?.type === "activity" ? parseDef(shape.props.def) : null;
  const ui = def ? editorKinds.get(def.kind) : undefined;
  if (!shape || !def || !ui?.Manage) return null;
  const Manage = ui.Manage;
  return (
    <SidePanel title={ui.manageLabel ?? "Manage"} onClose={onClose} wide>
      <Manage
        host={host}
        id={id}
        def={def}
        meKey={meKey}
        me={me}
        toast={(m) => editor.toast(m)}
        setDef={(next) => {
          if (shape.isLocked) return;
          editor.store.update(id, { props: { def: { ...next, kind: def.kind } } });
        }}
      />
    </SidePanel>
  );
}

/** Record (shared recorder), record-sound toggle and screenshot of the current view. */
function CaptureControls({ editor, recorder }: { editor: Editor; recorder: ScreenRecorder }) {
  const st = useSyncExternalStore(recorder.subscribe, recorder.getState);
  const [sound, setSound] = useState(readSound);
  const recording = st.status === "recording";
  const screenshot = async () => {
    const blob = await canvasPng(editor.sceneCanvas);
    if (!blob) return editor.toast("Couldn't capture the screen.");
    downloadBlob(blob, captureFileName(editor.store.getName(), "screenshot", new Date(), "png"));
    editor.toast("Screenshot saved to your downloads");
  };
  return (
    <>
      {recordingSupported() &&
        (recording ? (
          <button className="ob-btn ob-rec-on" aria-label="Stop recording and save" title="Stop recording and save" onClick={() => recorder.stop()}>
            <span className="ob-rec-dot" aria-hidden="true" />
            <RecClock startedAt={st.startedAt} />
          </button>
        ) : (
          <button
            className="ob-btn"
            aria-label="Record screen"
            title={sound ? "Record screen with sound" : "Record screen without sound"}
            onClick={() =>
              void beginRecording(recorder, editor, { mic: sound, sound })
            }
          >
            <Icon name="record" />
          </button>
        ))}
      {recordingSupported() && (
        <button
          className="ob-btn"
          aria-label="Record sound"
          title={recording ? "Sound can be changed before recording starts" : sound ? "Sound on: records tab audio and your mic" : "Sound off: video only"}
          aria-pressed={sound}
          // aria-disabled, not disabled: the tooltip still shows while recording.
          aria-disabled={recording || undefined}
          onClick={() => {
            if (recording) return;
            writeSound(!sound);
            setSound(!sound);
          }}
        >
          <Icon name={sound ? "sound" : "soundOff"} />
        </button>
      )}
      <button className="ob-btn" aria-label="Take screenshot" title="Take screenshot of this view" onClick={() => void screenshot()}>
        <Icon name="camera" />
      </button>
    </>
  );
}

/** Cmd/Ctrl+Alt+P toggles presenting; while presenting, arrows/space/PageUp/PageDown move and Esc stops. */
function usePresentShortcut(session: BoardSession, editor: Editor) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === "KeyP") {
        e.preventDefault();
        e.stopImmediatePropagation();
        const v = session.getView();
        if (v.presenting) session.stopPresenting();
        else if (!session.startPresenting()) editor.toast("Couldn't start presenting.");
        return;
      }
      if (!session.getView().presenting || typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const next = ["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key);
      const prev = ["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key);
      if (!next && !prev && e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        if (!document.fullscreenElement) session.stopPresenting();
      } else session.step(next ? 1 : -1);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [session, editor]);
}

/** Longest delay setTimeout takes (2^31-1 ms); longer ones fire at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** Toast and chime once when a running timer reaches zero (on every client that saw it run). */
function useTimerAlarm(session: BoardSession, editor: Editor) {
  const view = useSession(session);
  const t = view.timer;
  // Keyed on the values, not the object: every session update makes a new timer object.
  const timerId = t?.id ?? null;
  const endsAt = t?.endsAt ?? null;
  const remainingMs = t?.remainingMs ?? null;
  useEffect(() => {
    if (timerId === null || endsAt === null) return;
    const left = Math.max(0, endsAt - Date.now());
    if (left <= 0) return;
    const id = window.setTimeout(() => {
      editor.toast("Time's up");
      chime();
    }, Math.min(left, MAX_TIMEOUT_MS));
    return () => clearTimeout(id);
  }, [timerId, endsAt, remainingMs, editor]);
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

interface Floater {
  id: string;
  emoji: string;
  name: string;
  x: number;
}
interface Confetti {
  id: string;
  bits: Array<{ x: number; d: number; r: number; c: string; delay: number }>;
}
const CONFETTI_COLORS = ["#e03131", "#f08c00", "#fcc419", "#2f9e44", "#1971c2", "#9c36b5", "#e64980"];
const rand = (a: number, b: number) => a + Math.random() * (b - a);

function ReactionsLayer({ session, engage }: { session: BoardSession; engage?: EngageHostApi }) {
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [confetti, setConfetti] = useState<Confetti[]>([]);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const live = timers.current;
    // Each timer drops itself from the set when it fires, so the set never grows.
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        live.delete(id);
        fn();
      }, ms);
      live.add(id);
    };
    // Audience (engage) reactions are anonymous: emoji only, no name.
    const show = (r: Reaction, named = true) => {
      // Reactions older than a few seconds (a late sync) aren't news.
      if (Math.abs(Date.now() - r.at) > 15_000) return;
      const f: Floater = { id: r.id, emoji: r.emoji, name: reactionName(r, named), x: rand(8, 88) };
      setFloaters((l) => [...l.slice(-24), f]);
      later(() => setFloaters((l) => l.filter((x) => x.id !== f.id)), 3200);
      if (r.emoji === CELEBRATE) {
        const c: Confetti = {
          id: r.id,
          bits: Array.from({ length: 48 }, () => ({
            x: rand(0, 100), d: rand(1.6, 2.8), r: rand(-540, 540),
            c: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)]!, delay: rand(0, 0.4),
          })),
        };
        setConfetti((l) => [...l.slice(-2), c]);
        later(() => setConfetti((l) => l.filter((x) => x.id !== c.id)), 3400);
      }
    };
    // Board reactions, plus audience reactions from the engage session (host tabs).
    const offs = [session.onReaction((r) => show(r)), ...(engage ? [engage.onReaction((r) => show(r, false))] : [])];
    return () => {
      offs.forEach((o) => o());
      live.forEach(clearTimeout);
      live.clear();
    };
  }, [session, engage]);
  return (
    <div className="ob-reaction-layer" aria-hidden="true">
      {floaters.map((f) => (
        <div key={f.id} className="ob-floater" style={{ left: `${f.x}%` }}>
          <span className="ob-floater-emoji">{f.emoji}</span>
          {f.name && <span className="ob-floater-name">{f.name}</span>}
        </div>
      ))}
      {confetti.map((c) =>
        c.bits.map((b, i) => (
          <span
            key={`${c.id}-${i}`}
            className="ob-confetti"
            style={{ left: `${b.x}%`, background: b.c, animationDuration: `${b.d}s`, animationDelay: `${b.delay}s`, ["--ob-spin" as string]: `${b.r}deg` }}
          />
        )),
      )}
    </div>
  );
}
