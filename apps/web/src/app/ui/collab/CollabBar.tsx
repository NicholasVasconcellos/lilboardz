/** Top-right collaboration bar: session tools, chat, recording, people, present, updates, share. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  MAX_CHAT_TEXT, MAX_NOTE_TEXT, MAX_POLL_OPTION, MAX_POLL_OPTIONS, MAX_POLL_QUESTION, MAX_VOTE_TITLE, MIN_POLL_OPTIONS, REACTION_EMOJIS,
  pollOpen, timerRemaining, type Poll,
} from "@open-board/schema/collab";
import type { Editor } from "../../engine/editor";
import { isMac } from "../../engine/editor";
import type { LiveSync, PeerInfo } from "../../../sync/live";
import type { BoardSession, Panel } from "../../../sync/session";
import { cleanName, initials, MAX_USER_NAME, PRESENCE_COLORS, type PeerUser } from "../../../sync/presence";
import { Icon } from "../icons";
import { useUi } from "../useEditor";
import { useLive, ShareButton } from "../Collab";
import { fmtClock, fmtLeft, focusChipExpand, useDismiss, useSession } from "./useSession";
import { recordingSupported, type ScreenRecorder } from "./recorder";
import { shapeLabel } from "./labels";
import { EngagePanel } from "../engage/EngagePanel";
import type { EngageCtx } from "../engage/useEngage";

const alt = isMac ? "⌥" : "Alt+";
const mod = isMac ? "⌘" : "Ctrl+";
export const PRESENT_KEYS = `${mod}${alt}P`;

export function CollabBar(props: { editor: Editor; live: LiveSync; session: BoardSession; recorder: ScreenRecorder; engage?: EngageCtx | null }) {
  const { editor, live, session, recorder, engage } = props;
  // The open panel lives in the session (local to this device) so the chips can open it too.
  const view = useSession(session);
  const panel = view.panel;
  const toggle = (p: Exclude<Panel, null>) => session.togglePanel(p);
  const close = useCallback(() => session.setPanel(null), [session]);
  const minimizer = (kind: "timer" | "vote" | "poll") => () => {
    session.setPanel(null);
    focusChipExpand(kind);
  };
  // Live features minimize into their chip; otherwise the panel just closes.
  const minTimer = view.timer ? minimizer("timer") : undefined;
  const minVote = view.vote?.status === "open" ? minimizer("vote") : undefined;
  const minPoll = view.poll ? minimizer("poll") : undefined;

  return (
    <>
      <div className="ob-island ob-topright">
        <CollabMenu
          session={session}
          active={panel === "timer" || panel === "vote" || panel === "poll" || panel === "private" || panel === "note" || panel === "engage"}
          engage={!!engage}
          onPick={toggle}
        />
        <button
          className="ob-btn ob-badged"
          aria-label={view.unread ? `Chat, ${view.unread} new` : "Chat"}
          title="Chat"
          aria-pressed={panel === "chat"}
          onClick={() => toggle("chat")}
        >
          <Icon name="chat" />
          {view.unread > 0 && <span className="ob-badge">{view.unread > 9 ? "9+" : view.unread}</span>}
        </button>
        <RecordButton recorder={recorder} editor={editor} />
        <UpdatesButton editor={editor} />
        <People live={live} />
        <button
          className="ob-btn ob-present-btn"
          aria-label="Start presenting the board"
          title={`Start presenting the board · ${PRESENT_KEYS}`}
          aria-pressed={view.presenting}
          onClick={() => {
            if (view.presenting) session.stopPresenting();
            else if (!session.startPresenting()) editor.toast("Couldn't start presenting.");
          }}
        >
          <Icon name="play" />
        </button>
        <ShareButton editor={editor} />
      </div>
      {panel === "chat" && <ChatPanel session={session} onClose={close} />}
      {panel === "timer" && <TimerPanel session={session} onClose={close} onMinimize={minTimer} />}
      {panel === "vote" && <VotePanel session={session} editor={editor} onClose={close} onMinimize={minVote} />}
      {panel === "poll" && <PollPanel session={session} editor={editor} onClose={close} onMinimize={minPoll} />}
      {panel === "private" && <PrivatePanel session={session} onClose={close} />}
      {panel === "note" && <NotePanel session={session} onClose={close} />}
      {panel === "engage" && engage && (
        <SidePanel title="Engage" onClose={close} wide>
          <EngagePanel host={engage.host} editor={editor} onShowJoin={() => engage.ui.set({ join: true })} />
        </SidePanel>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Collaboration tools menu
// ---------------------------------------------------------------------------

function CollabMenu({ session, active, engage, onPick }: { session: BoardSession; active: boolean; engage: boolean; onPick: (p: Exclude<Panel, null>) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const view = useSession(session);
  const pick = (p: Exclude<Panel, null>) => () => {
    setOpen(false);
    onPick(p);
  };
  const timerOn = !!view.timer;
  return (
    <div className="ob-pop-wrap" ref={ref}>
      <button
        className="ob-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={active}
        aria-label="Collaboration tools"
        title="Collaboration tools: reactions, timer, voting, poll, private mode, note, engage"
        onClick={() => setOpen(!open)}
      >
        <Icon name="collab" />
      </button>
      {open && (
        <div className="ob-island ob-menu ob-collab-menu" role="menu">
          <div className="ob-reactions" role="group" aria-label="Send a reaction">
            {REACTION_EMOJIS.map((e) => (
              <button key={e} className="ob-reaction" role="menuitem" aria-label={`React ${e}`} onClick={() => session.react(e)}>
                {e}
              </button>
            ))}
          </div>
          <hr />
          <button role="menuitem" onClick={pick("timer")}>
            <Icon name="timer" size={20} /> Timer {timerOn && <span className="ob-menu-on">On</span>}
          </button>
          <button role="menuitem" onClick={pick("vote")}>
            <Icon name="vote" size={20} /> Voting {view.vote?.status === "open" && <span className="ob-menu-on">Open</span>}
          </button>
          <button role="menuitem" onClick={pick("poll")}>
            <Icon name="poll" size={20} /> Poll {view.pollOpen && <span className="ob-menu-on">Open</span>}
          </button>
          <button role="menuitem" onClick={pick("private")}>
            <Icon name="eyeoff" size={20} /> Private mode {view.privateMode && <span className="ob-menu-on">On</span>}
          </button>
          <button role="menuitem" onClick={pick("note")}>
            <Icon name="note" size={20} /> Note
          </button>
          {engage && (
            <button role="menuitem" onClick={pick("engage")}>
              <Icon name="share" size={20} /> Engage
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Session side panel. With `onMinimize` (the feature is live and has a chip), the header
 * shows a minimize button instead of close, and Esc minimizes.
 */
export function SidePanel(props: { title: string; onClose: () => void; onMinimize?: () => void; children: React.ReactNode; wide?: boolean }) {
  const { title, onClose, onMinimize, children, wide } = props;
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = onMinimize ?? onClose;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.contains(document.activeElement)) dismiss();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [dismiss]);
  return (
    <section ref={ref} className={`ob-island ob-panel${wide ? " ob-panel-wide" : ""}`} role="dialog" aria-label={title}>
      <header className="ob-panel-head">
        <h2>{title}</h2>
        {onMinimize ? (
          <button className="ob-btn ob-btn-sm" aria-label={`Minimize ${title}`} title="Minimize" onClick={onMinimize}>
            <Icon name="minus" size={18} />
          </button>
        ) : (
          <button className="ob-btn ob-btn-sm" aria-label={`Close ${title}`} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

const PRESETS = [1, 3, 5, 10, 15];

interface PanelProps {
  session: BoardSession;
  onClose: () => void;
  onMinimize?: () => void;
}

function TimerPanel({ session, onClose, onMinimize }: PanelProps) {
  const view = useSession(session);
  const [min, setMin] = useState("5");
  const c = session.collab;
  const t = view.timer;
  const start = (m: number) => m > 0 && c.startTimer(m * 60_000, session.me());
  return (
    <SidePanel title="Timer" onClose={onClose} onMinimize={onMinimize}>
      {t ? (
        <>
          <TimerReadout session={session} big />
          <div className="ob-row">
            {t.endsAt === null ? (
              <button className="ob-pill ob-pill-primary" onClick={() => c.resumeTimer()}>Resume</button>
            ) : (
              <button className="ob-pill" onClick={() => c.pauseTimer()}>Pause</button>
            )}
            <button className="ob-pill" onClick={() => c.addTime(60_000)}>+1 min</button>
            <button className="ob-pill" onClick={() => c.stopTimer()}>Stop</button>
          </div>
          <p className="ob-pop-help">Everyone on the board sees this timer. Started by {t.by.name}.</p>
        </>
      ) : (
        <>
          <div className="ob-row" role="group" aria-label="Quick start">
            {PRESETS.map((m) => (
              <button key={m} className="ob-pill" onClick={() => start(m)}>{m} min</button>
            ))}
          </div>
          <form
            className="ob-row"
            onSubmit={(e) => {
              e.preventDefault();
              start(Number(min));
            }}
          >
            <label className="ob-pop-label" htmlFor="ob-timer-min">Minutes</label>
            <input id="ob-timer-min" className="ob-input ob-input-sm" type="number" min={1} max={1440} value={min} onChange={(e) => setMin(e.target.value)} />
            <button className="ob-pill ob-pill-primary" type="submit">Start</button>
          </form>
          <p className="ob-pop-help">Starts a countdown for everyone on the board.</p>
        </>
      )}
    </SidePanel>
  );
}

export function TimerReadout({ session, big }: { session: BoardSession; big?: boolean }) {
  const view = useSession(session);
  const [, tick] = useState(0);
  const t = view.timer;
  useEffect(() => {
    if (!t || t.endsAt === null) return;
    const id = window.setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [t]);
  if (!t) return null;
  const left = timerRemaining(t);
  return (
    <span className={`ob-timer-readout${big ? " ob-timer-big" : ""}${left === 0 ? " ob-timer-done" : ""}`} role="timer" aria-live="off">
      {left === 0 ? "Time's up" : fmtClock(left)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Voting
// ---------------------------------------------------------------------------

function VotePanel({ session, editor, onClose, onMinimize }: PanelProps & { editor: Editor }) {
  const view = useSession(session);
  const [title, setTitle] = useState("");
  const [per, setPer] = useState(3);
  const c = session.collab;
  const v = view.vote;
  const exists = (id: string) => !!editor.store.getShape(id);
  const results = v ? c.results(exists) : null;
  return (
    <SidePanel title="Voting" onClose={onClose} onMinimize={onMinimize}>
      {!v && (
        <form
          className="ob-col"
          onSubmit={(e) => {
            e.preventDefault();
            c.startVote(title || "Vote", per, session.me());
          }}
        >
          <label className="ob-pop-label" htmlFor="ob-vote-title">What are we voting on?</label>
          <input id="ob-vote-title" className="ob-input" maxLength={MAX_VOTE_TITLE} placeholder="Best idea" value={title} onChange={(e) => setTitle(e.target.value)} />
          <label className="ob-pop-label" htmlFor="ob-vote-per">Votes per person</label>
          <select id="ob-vote-per" className="ob-input" value={per} onChange={(e) => setPer(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button className="ob-pill ob-pill-primary" type="submit">Start voting</button>
          <p className="ob-pop-help">People select items on the board and press Vote. Results show when voting ends.</p>
        </form>
      )}
      {v?.status === "open" && (
        <div className="ob-col">
          <p className="ob-vote-title">{v.title}</p>
          <p className="ob-pop-help">
            {results!.voters} {results!.voters === 1 ? "person has" : "people have"} voted. {v.votesPerPerson} votes each.
          </p>
          <button className="ob-pill ob-pill-primary" onClick={() => c.closeVote()}>End voting and show results</button>
          <button className="ob-pill" onClick={() => c.clearVote()}>Cancel vote</button>
        </div>
      )}
      {v?.status === "closed" && (
        <div className="ob-col">
          <p className="ob-vote-title">{v.title}: results</p>
          <p className="ob-pop-help">{results!.voters} voted.</p>
          {results!.rows.length === 0 && <p className="ob-pop-help">No votes.</p>}
          <ol className="ob-results">
            {results!.rows.slice(0, 20).map((r) => {
              const s = editor.store.getShape(r.shapeId);
              return (
                <li key={r.shapeId}>
                  <button
                    className="ob-result"
                    onClick={() => {
                      editor.setSelection([r.shapeId]);
                      const b = editor.contentBounds([r.shapeId]);
                      if (b) editor.showBox({ x: b.x - 200, y: b.y - 200, w: b.w + 400, h: b.h + 400 });
                    }}
                  >
                    <span className="ob-result-label">{s ? shapeLabel(s) : "Deleted item"}</span>
                    <span className="ob-result-n">{r.votes}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <button className="ob-pill" onClick={() => c.clearVote()}>Clear results</button>
        </div>
      )}
    </SidePanel>
  );
}

// ---------------------------------------------------------------------------
// Poll
// ---------------------------------------------------------------------------

/** Duration presets, in minutes (the last is one day). */
const POLL_PRESETS: Array<[number, string]> = [[1, "1 min"], [5, "5 min"], [15, "15 min"], [60, "1 hour"], [1440, "1 day"]];
const MAX_POLL_MINUTES = 7 * 24 * 60;

/** Re-renders every second while the poll runs, so countdowns move and the view flips at the end. */
function usePollTick(p: Poll | null) {
  const [, tick] = useState(0);
  const open = !!p && pollOpen(p);
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [open, p?.id]);
}

export function PollCountdown({ poll }: { poll: Poll }) {
  usePollTick(poll);
  const open = pollOpen(poll);
  return (
    <span className={`ob-timer-readout${open ? "" : " ob-chip-muted"}`} role="timer" aria-live="off">
      {open ? `${fmtLeft(Math.max(0, poll.endsAt - Date.now()))} left` : "Ended"}
    </span>
  );
}

function PollPanel({ session, editor, onClose, onMinimize }: PanelProps & { editor: Editor }) {
  const view = useSession(session);
  const p = view.poll;
  return (
    <SidePanel title="Poll" onClose={onClose} onMinimize={onMinimize}>
      {!p ? <PollForm session={session} editor={editor} /> : view.pollOpen ? <PollVote session={session} poll={p} /> : <PollResults session={session} poll={p} />}
    </SidePanel>
  );
}

function PollForm({ session, editor }: { session: BoardSession; editor: Editor }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [minutes, setMinutes] = useState(5);
  const [custom, setCustom] = useState("");
  const filled = options.filter((o) => o.trim()).length;
  const mins = custom.trim() ? Number(custom) : minutes;
  const minsOk = Number.isFinite(mins) && mins >= 1 && mins <= MAX_POLL_MINUTES;
  const ready = !!question.trim() && filled >= MIN_POLL_OPTIONS && minsOk;
  const setOption = (i: number, v: string) => setOptions((l) => l.map((o, j) => (j === i ? v : o)));
  return (
    <form
      className="ob-col ob-poll-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        try {
          session.collab.startPoll(question, options, mins * 60_000, session.me());
        } catch {
          editor.toast(`A poll needs a question and at least ${MIN_POLL_OPTIONS} options.`);
        }
      }}
    >
      <label className="ob-pop-label" htmlFor="ob-poll-q">Question</label>
      <input id="ob-poll-q" className="ob-input" maxLength={MAX_POLL_QUESTION} placeholder="Where should we go for lunch?" value={question} onChange={(e) => setQuestion(e.target.value)} />
      <span className="ob-pop-label" id="ob-poll-opts">Options</span>
      <ol className="ob-poll-edit" aria-labelledby="ob-poll-opts">
        {options.map((o, i) => (
          <li key={i} className="ob-row">
            <input
              className="ob-input ob-input-sm"
              aria-label={`Option ${i + 1}`}
              maxLength={MAX_POLL_OPTION}
              placeholder={`Option ${i + 1}`}
              value={o}
              onChange={(e) => setOption(i, e.target.value)}
            />
            {options.length > MIN_POLL_OPTIONS && (
              <button type="button" className="ob-btn ob-btn-sm" aria-label={`Remove option ${i + 1}`} onClick={() => setOptions((l) => l.filter((_, j) => j !== i))}>
                <Icon name="close" size={16} />
              </button>
            )}
          </li>
        ))}
      </ol>
      {options.length < MAX_POLL_OPTIONS && (
        <button type="button" className="ob-pill ob-pill-sm ob-poll-add" onClick={() => setOptions((l) => [...l, ""])}>
          <Icon name="plus" size={16} /> Add option
        </button>
      )}
      <span className="ob-pop-label" id="ob-poll-len">Runs for</span>
      <div className="ob-row" role="group" aria-labelledby="ob-poll-len">
        {POLL_PRESETS.map(([m, label]) => (
          <button
            key={m}
            type="button"
            className="ob-pill ob-pill-sm"
            aria-pressed={!custom.trim() && minutes === m}
            onClick={() => {
              setMinutes(m);
              setCustom("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="ob-row">
        <label className="ob-pop-label" htmlFor="ob-poll-min">Or minutes</label>
        <input
          id="ob-poll-min"
          className="ob-input ob-input-sm ob-poll-min"
          type="number"
          min={1}
          max={MAX_POLL_MINUTES}
          placeholder="Custom"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
        />
      </div>
      <button className="ob-pill ob-pill-primary" type="submit" disabled={!ready}>Start poll</button>
      <p className="ob-pop-help">Everyone on the board picks one option. The poll ends by itself; results stay until cleared. For an audience on phones, add a Multiple choice activity instead.</p>
    </form>
  );
}

function PollVote({ session, poll }: { session: BoardSession; poll: Poll }) {
  const c = session.collab;
  const mine = c.pollBallot(session.key);
  const { voters } = c.pollResults();
  return (
    <div className="ob-col">
      <p className="ob-vote-title">{poll.question}</p>
      <div className="ob-poll-options" role="group" aria-label="Options">
        {poll.options.map((o, i) => (
          <button
            key={i}
            className="ob-poll-option"
            aria-pressed={mine === i}
            onClick={() => session.setPollBallot(mine === i ? null : i)}
          >
            <span className="ob-poll-mark" aria-hidden="true">{mine === i && <Icon name="check" size={14} />}</span>
            <span className="ob-result-label">{o}</span>
          </button>
        ))}
      </div>
      <p className="ob-pop-help">
        <PollCountdown poll={poll} /> · {voters} {voters === 1 ? "person has" : "people have"} voted. Started by {poll.by.name}.
      </p>
      <button className="ob-pill ob-pill-primary" onClick={() => c.closePoll()}>End poll now</button>
      <button className="ob-pill" onClick={() => c.clearPoll()}>Delete poll</button>
    </div>
  );
}

function PollResults({ session, poll }: { session: BoardSession; poll: Poll }) {
  const c = session.collab;
  const { voters, counts } = c.pollResults();
  const mine = c.pollBallot(session.key);
  const top = Math.max(1, ...counts);
  return (
    <div className="ob-col">
      <p className="ob-vote-title">{poll.question}</p>
      <p className="ob-pop-help">Ended · {voters} voted.</p>
      <ol className="ob-results">
        {poll.options.map((o, i) => {
          const n = counts[i] ?? 0;
          return (
            <li key={i} className="ob-poll-row">
              <span className="ob-poll-row-head">
                <span className="ob-result-label">
                  {o}
                  {mine === i ? " (you)" : ""}
                </span>
                <span className="ob-result-n">{n}</span>
              </span>
              <span className="ob-poll-bar" aria-hidden="true">
                <span style={{ width: `${(n / top) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ol>
      <button className="ob-pill" onClick={() => c.clearPoll()}>Clear</button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Private mode, note
// ---------------------------------------------------------------------------

function PrivatePanel({ session, onClose }: { session: BoardSession; onClose: () => void }) {
  const view = useSession(session);
  const m = view.privateMode;
  return (
    <SidePanel title="Private mode" onClose={onClose}>
      {m ? (
        <>
          <p className="ob-pop-help">
            <strong>On</strong> (started by {m.by.name}). New items stay hidden from others until someone reveals them.
          </p>
          <button className="ob-pill ob-pill-primary" onClick={() => session.collab.revealPrivate()}>Reveal everything</button>
        </>
      ) : (
        <>
          <p className="ob-pop-help">
            Everyone adds ideas without seeing each other's new items. Reveal when you're ready, so nobody gets anchored.
          </p>
          <button className="ob-pill ob-pill-primary" onClick={() => session.collab.startPrivateMode(session.me())}>Turn on for everyone</button>
          <p className="ob-pop-help">Hidden items are still in the shared board data. This is for focus, not secrecy.</p>
        </>
      )}
    </SidePanel>
  );
}

function NotePanel({ session, onClose }: { session: BoardSession; onClose: () => void }) {
  const view = useSession(session);
  const remote = view.note?.text ?? "";
  const [draft, setDraft] = useState(remote);
  const editing = useRef(false);
  const timer = useRef(0);
  /** Text typed but not saved yet (the 600 ms debounce is pending). */
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (!editing.current) setDraft(remote);
  }, [remote]);
  const save = (text: string) => {
    clearTimeout(timer.current);
    pending.current = null;
    if (text !== (session.collab.note()?.text ?? "")) session.collab.setNote(text, session.me());
  };
  // Closing the panel (Esc, close button) within the debounce still saves the edit.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      const text = pending.current;
      pending.current = null;
      if (text !== null && text !== (session.collab.note()?.text ?? "")) session.collab.setNote(text, session.me());
    },
    [session],
  );
  return (
    <SidePanel title="Note" onClose={onClose} wide>
      <textarea
        className="ob-input ob-note"
        aria-label="Board note"
        placeholder="Agenda, goals, decisions… everyone on the board sees this note."
        maxLength={MAX_NOTE_TEXT}
        value={draft}
        onFocus={() => (editing.current = true)}
        onBlur={() => {
          editing.current = false;
          save(draft);
        }}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          pending.current = v;
          clearTimeout(timer.current);
          timer.current = window.setTimeout(() => save(v), 600);
        }}
      />
      {view.note && <p className="ob-pop-help">Last edit by {view.note.by.name}.</p>}
    </SidePanel>
  );
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

function ChatPanel({ session, onClose }: { session: BoardSession; onClose: () => void }) {
  const view = useSession(session);
  const [text, setText] = useState("");
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    session.markChatSeen();
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view.chat.length, session]);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    try {
      session.collab.sendMessage(t, session.me());
      setText("");
    } catch {
      /* empty after cleaning */
    }
  };
  return (
    <SidePanel title="Board chat" onClose={onClose} wide>
      <ol className="ob-chat" ref={list} aria-live="polite">
        {view.chat.length === 0 && <li className="ob-pop-help">No messages yet. Say hi.</li>}
        {view.chat.map((m) => (
          <li key={m.id} className={m.by.key === view.me.key ? "ob-chat-me" : ""}>
            <span className="ob-chat-who" style={{ color: m.by.color }}>
              {m.by.name}
              {m.by.isAgent ? " (AI)" : ""}
            </span>
            <span className="ob-chat-time">{new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
            <p className="ob-chat-text">{m.text}</p>
          </li>
        ))}
      </ol>
      <form
        className="ob-row"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          className="ob-input"
          aria-label="Message"
          placeholder="Message everyone"
          maxLength={MAX_CHAT_TEXT}
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
        <button className="ob-pill ob-pill-primary" type="submit" disabled={!text.trim()}>Send</button>
      </form>
      <p className="ob-pop-help">Messages are saved on the board for anyone with the link.</p>
    </SidePanel>
  );
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

function RecordButton({ recorder, editor }: { recorder: ScreenRecorder; editor: Editor }) {
  const st = useSyncExternalStore(recorder.subscribe, recorder.getState);
  const [open, setOpen] = useState(false);
  const [mic, setMic] = useState(true);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  if (!recordingSupported()) return null;
  if (st.status === "recording") {
    return (
      <button className="ob-btn ob-rec-on" aria-label="Stop recording and save" title="Stop recording and save" onClick={() => recorder.stop()}>
        <span className="ob-rec-dot" aria-hidden="true" />
        <RecClock startedAt={st.startedAt} />
      </button>
    );
  }
  return (
    <div className="ob-pop-wrap" ref={ref}>
      <button className="ob-btn" aria-haspopup="dialog" aria-expanded={open} aria-label="Record screen" title="Record screen" onClick={() => setOpen(!open)}>
        <Icon name="record" />
      </button>
      {open && (
        <div className="ob-island ob-pop" role="dialog" aria-label="Record screen">
          <h2 className="ob-pop-title">Record screen</h2>
          <p className="ob-pop-help">Records this tab (or any screen you pick) to a video file on your device. Nothing is uploaded.</p>
          <label className="ob-check">
            <input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} /> Include my microphone
          </label>
          <button
            className="ob-pill ob-pill-primary"
            onClick={() => {
              setOpen(false);
              recorder.start({ mic }).catch((e: unknown) => {
                if ((e as Error)?.name !== "NotAllowedError") editor.toast("Couldn't start recording.");
              });
            }}
          >
            Start recording
          </button>
        </div>
      )}
    </div>
  );
}

export function RecClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  return <span className="ob-rec-time">{fmtClock(Math.max(0, now - startedAt))}</span>;
}

// ---------------------------------------------------------------------------
// Updates (comments sidebar, when present)
// ---------------------------------------------------------------------------

function UpdatesButton({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  // Tell the comments layer the bar has its button, so it drops its fallback one.
  useEffect(() => {
    editor.hasUpdatesButton = true;
    editor.emitUi();
    return () => {
      editor.hasUpdatesButton = false;
    };
  }, [editor]);
  const n = editor.openCommentCount();
  return (
    <button
      className="ob-btn ob-badged"
      aria-label={n ? `Updates, ${n} open` : "Updates"}
      title="Updates"
      aria-pressed={ui.updatesOpen}
      onClick={() => editor.toggleUpdates()}
    >
      <Icon name="updates" />
      {n > 0 && <span className="ob-badge">{n > 9 ? "9+" : n}</span>}
    </button>
  );
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

function Avatar({ user, size = 28 }: { user: PeerUser; size?: number }) {
  return (
    <span className="ob-avatar" style={{ background: user.color, width: size, height: size }} aria-hidden="true">
      {initials(user.name)}
      {user.isAgent && <span className="ob-ai-badge">AI</span>}
    </span>
  );
}

function People({ live }: { live: LiveSync }) {
  const st = useLive(live);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const shown = st.peers.slice(0, 2);
  const n = st.peers.length + 1;
  return (
    <div className="ob-pop-wrap" ref={ref}>
      <button
        className="ob-btn ob-people"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${n} ${n === 1 ? "person" : "people"} on this board`}
        title={st.state === "offline" ? "Offline. Changes save on this device." : `${n} on this board`}
        onClick={() => setOpen(!open)}
      >
        <span className="ob-avatars">
          <Avatar user={st.me} />
          {shown.map((p) => <Avatar key={p.clientId} user={p.user} />)}
          {st.peers.length > 2 && <span className="ob-avatar ob-avatar-more">+{st.peers.length - 2}</span>}
        </span>
        <span className={`ob-live-dot ob-live-dot-${st.state}`} aria-hidden="true" />
        <Icon name="chevron-down" size={18} />
      </button>
      {open && (
        <div className="ob-island ob-pop ob-people-pop" role="dialog" aria-label="People on this board">
          <p className="ob-pop-help">
            {st.state === "offline" ? "You're offline. Changes save on this device." : st.state === "connecting" ? "Connecting…" : st.peers.length ? `${n} people here` : "Only you are here. Share the link to work together."}
          </p>
          <MeRow live={live} me={st.me} />
          <ul className="ob-people-list">
            {st.peers.map((p) => (
              <PeerRow key={p.clientId} peer={p} live={live} following={st.following === p.clientId} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PeerRow({ peer, live, following }: { peer: PeerInfo; live: LiveSync; following: boolean }) {
  const followsMe = peer.following === live.awareness.clientID;
  return (
    <li className="ob-person">
      <Avatar user={peer.user} />
      <span className="ob-person-name">
        {peer.user.name}
        {peer.user.isAgent ? " (AI)" : ""}
        {followsMe && <span className="ob-person-note">follows you</span>}
      </span>
      <button className="ob-pill ob-pill-sm" aria-pressed={following} disabled={followsMe && !following} onClick={() => live.follow(following ? null : peer.clientId)}>
        {following ? "Stop" : "Follow"}
      </button>
    </li>
  );
}

function MeRow({ live, me }: { live: LiveSync; me: PeerUser }) {
  const [draft, setDraft] = useState(me.name);
  useEffect(() => setDraft(me.name), [me.name]);
  const commit = () => {
    const name = cleanName(draft);
    if (name && name !== me.name) live.setUser({ ...me, name });
    else setDraft(me.name);
  };
  return (
    <div className="ob-col">
      <div className="ob-person">
        <Avatar user={me} />
        <input
          className="ob-input ob-input-sm"
          aria-label="Your name"
          value={draft}
          maxLength={MAX_USER_NAME}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <span className="ob-person-note">you</span>
      </div>
      <div className="ob-pop-swatches" role="group" aria-label="Your color">
        {PRESENCE_COLORS.map((c) => (
          <button key={c} className="ob-swatch ob-swatch-sm" style={{ background: c }} aria-label={c} aria-pressed={me.color === c} onClick={() => live.setUser({ ...me, color: c })} />
        ))}
      </div>
    </div>
  );
}
