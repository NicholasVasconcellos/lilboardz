/**
 * Open-ended participant screen (plan 03, 3.6): type an answer, send up to maxPerPerson,
 * remove your own while open, read and like everyone's answers when the host shows them.
 * Writes go through the schema helpers (same guards as MCP). Text is React text only.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  MAX_OPEN_LIKES_PER_PERSON,
  MAX_OPEN_TEXT,
  cleanAnswer,
  openFull,
  openMine,
  openMyLikes,
  openRemove,
  openSend,
  openSetLike,
  type OpenDef,
} from "@open-board/schema/engage";
import type { KindJoinUI, KindScreenProps, ParticipantProps } from "../types";
import "./open.css";

export const WALL_PAGE = 50;
export const SEND_GAP_MS = 2000;
/** Connected this long with the activity still open: queued answers count as sent (the close, if any, has synced). */
export const SYNC_SETTLE_MS = 3000;
const STATUS_MS = 3000;

export const OPEN_COPY = {
  placeholder: "Type your answer",
  send: "Send",
  sent: "Sent.",
  anonymous: "Answers are anonymous.",
  sendingAs: (n: string) => `Sending as ${n}.`,
  more: (n: number) => `You can send ${n} more.`,
  allSent: (n: number) => `You've sent all ${n} answer${n === 1 ? "" : "s"}.`,
  shortened: `Shortened to ${MAX_OPEN_TEXT} characters.`,
  duplicate: "You already sent that.",
  failed: "Your answer could not be sent. Try again.",
  yours: "Your answers",
  remove: "Remove",
  hiddenByHost: "Hidden by the host",
  waiting: "Waiting to send",
  droppedClosed: "This activity closed before your answer was sent.",
  closed: "This activity is closed.",
  resultsHidden: "Answers are hidden for now.",
  wallTitle: (n: number) => `Everyone's answers (${n})`,
  none: "No answers yet.",
  showMore: "Show more",
  likesUsed: `You've used all ${MAX_OPEN_LIKES_PER_PERSON} likes.`,
} as const;

const points = (s: string) => [...s].length;
const cut = (s: string) => [...s].slice(0, MAX_OPEN_TEXT).join("");

/** Re-render on any engage doc change. */
function useEngageVersion(engage: KindScreenProps["engage"]): number {
  const v = useRef(0);
  return useSyncExternalStore(
    (l) =>
      engage.subscribe(() => {
        v.current++;
        l();
      }),
    () => v.current,
  );
}

export function OpenSession({ def: d, activityId: id, engage, participantKey, name, color, state, hidden, connected, heading, onScreen }: KindScreenProps<OpenDef>) {
  const def = d as OpenDef;
  const me = { key: participantKey, name, color };
  const version = useEngageVersion(engage);
  const mine = useMemo(() => openMine(engage, id, me.key), [engage, id, me.key, version]);
  const likes = useMemo(() => new Set(openMyLikes(engage, id, me.key)), [engage, id, me.key, version]);
  const wall = useMemo(() => {
    if (hidden) return null;
    const r = openFull(engage, id);
    return r ? r.answers.filter((a) => !a.hidden) : [];
  }, [engage, id, hidden, version]);

  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSent, setLastSent] = useState(0);
  const [, tick] = useState(0);
  const [pending, setPending] = useState<string[]>([]);
  const [dropped, setDropped] = useState(false);
  const [shown, setShown] = useState(WALL_PAGE);
  const area = useRef<HTMLTextAreaElement>(null);
  const allLine = useRef<HTMLParagraphElement>(null);

  const open = state === "open";
  const left = Math.max(0, def.maxPerPerson - mine.length);
  const cleaned = cleanAnswer(text);
  const tooFast = Date.now() - lastSent < SEND_GAP_MS;
  const mineIds = useMemo(() => new Set(mine.map((m) => m.id)), [mine]);
  // J6 once something is sent (the join page shows reactions there).
  const screen = !open ? "J7" : mine.length > 0 ? "J6" : "J5";
  useEffect(() => onScreen?.(screen), [screen, onScreen]);

  // Closed before a queued answer went out: drop it (3.6), so a late sync cannot add it to the closed card.
  // Runs before the settle effect below, which would otherwise mark it as sent.
  useEffect(() => {
    if (open || !pending.length) return;
    for (const p of pending) engage.retract(id, me.key, p);
    setDropped(true);
    setPending([]);
  }, [open, pending, engage, id, me.key]);
  // Answers written while offline count as sent once we have been connected for SYNC_SETTLE_MS with the
  // activity still open: a close made while we were away syncs first and the effect above drops them.
  const isConnected = useRef(connected);
  isConnected.current = connected;
  useEffect(() => {
    if (!open || !pending.length) return;
    let since = 0;
    const t = setInterval(() => {
      if (!isConnected.current()) since = 0;
      else if (!since) since = Date.now();
      else if (Date.now() - since >= SYNC_SETTLE_MS) setPending([]);
    }, SYNC_SETTLE_MS / 6);
    return () => clearInterval(t);
  }, [open, pending.length]);
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), STATUS_MS);
    return () => clearTimeout(t);
  }, [status]);
  useEffect(() => {
    if (!lastSent) return;
    const t = setTimeout(() => tick((n) => n + 1), SEND_GAP_MS);
    return () => clearTimeout(t);
  }, [lastSent]);

  const send = () => {
    if (!cleaned || tooFast || !open) return;
    try {
      const r = openSend(engage, id, me.key, cleaned, { name: me.name ?? undefined, color: me.color });
      if (!connected()) setPending((p) => [...p, r.answerId]);
      setText("");
      setError(null);
      setStatus(OPEN_COPY.sent);
      setLastSent(Date.now());
      requestAnimationFrame(() => (r.remaining > 0 ? area.current : allLine.current)?.focus());
    } catch (e) {
      setError(e instanceof Error && /already/.test(e.message) ? OPEN_COPY.duplicate : OPEN_COPY.failed);
    }
  };

  const toggleLike = (answerId: string, on: boolean) => {
    try {
      openSetLike(engage, id, me.key, answerId, on);
      setError(null);
    } catch (e) {
      if (e instanceof Error && e.message === OPEN_COPY.likesUsed) setError(OPEN_COPY.likesUsed);
    }
  };

  const droppedClosed = !open && (dropped || pending.length > 0);
  const visibleWall = wall?.slice(0, shown) ?? [];

  return (
    <div className="ob-open">
      {heading(def.title)}
      {open && left > 0 && (
        <form
          className="ob-open-form"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={area}
            className="ob-open-input"
            rows={3}
            aria-label={def.title}
            placeholder={OPEN_COPY.placeholder}
            enterKeyHint="send"
            value={text}
            onChange={(e) => {
              const v = e.target.value;
              if (points(v) > MAX_OPEN_TEXT) {
                setText(cut(v));
                setError(OPEN_COPY.shortened);
              } else {
                setText(v);
                if (error === OPEN_COPY.duplicate || error === OPEN_COPY.shortened) setError(null);
              }
            }}
            onKeyDown={(e) => {
              // IME: Enter confirms the composition (Safari reports it as keyCode 229 with isComposing false).
              if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault(); // single line; Shift+Enter does nothing
              if (!e.shiftKey) send();
            }}
          />
          <p className="ob-open-counter" aria-live={MAX_OPEN_TEXT - points(text) <= 20 ? "polite" : "off"}>
            {points(text)}/{MAX_OPEN_TEXT}
          </p>
          <button type="submit" className="ob-join-btn ob-join-primary" disabled={!cleaned || tooFast}>
            {OPEN_COPY.send}
          </button>
          <p className="ob-join-line">
            {def.anonymous ? OPEN_COPY.anonymous : OPEN_COPY.sendingAs(me.name ?? "")}
            {def.maxPerPerson > 1 && <> {OPEN_COPY.more(left)}</>}
          </p>
        </form>
      )}
      {open && left === 0 && (
        <p className="ob-join-line" tabIndex={-1} ref={allLine}>
          {OPEN_COPY.allSent(def.maxPerPerson)}
        </p>
      )}
      {!open && <p className="ob-join-line">{OPEN_COPY.closed}</p>}
      {droppedClosed && <p className="ob-join-line ob-join-warn">{OPEN_COPY.droppedClosed}</p>}
      <p className="ob-join-line" role="status">
        {error ?? status ?? ""}
      </p>

      {mine.length > 0 && (
        <section className="ob-open-section" aria-labelledby="ob-open-mine">
          <h2 id="ob-open-mine" className="ob-open-h2">{OPEN_COPY.yours}</h2>
          <ul className="ob-open-list">
            {mine.map((m) => (
              <li key={m.id} className={m.hidden ? "ob-open-item ob-open-hidden" : "ob-open-item"}>
                <span className="ob-open-text">{m.text}</span>
                {m.hidden && <span className="ob-open-tag">{OPEN_COPY.hiddenByHost}</span>}
                {!m.hidden && pending.includes(m.id) && <span className="ob-open-tag">{OPEN_COPY.waiting}</span>}
                {open && !m.hidden && (
                  <button
                    type="button"
                    className="ob-join-link"
                    aria-label={`Remove answer: ${[...m.text].slice(0, 40).join("")}`}
                    onClick={() => {
                      try {
                        openRemove(engage, id, me.key, m.id);
                        setPending((p) => p.filter((x) => x !== m.id));
                      } catch {
                        setError(OPEN_COPY.failed);
                      }
                    }}
                  >
                    {OPEN_COPY.remove}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {wall === null ? (
        <p className="ob-join-line">{OPEN_COPY.resultsHidden}</p>
      ) : (
        <section className="ob-open-section" aria-labelledby="ob-open-wall">
          <h2 id="ob-open-wall" className="ob-open-h2">{OPEN_COPY.wallTitle(wall.length)}</h2>
          {wall.length === 0 ? (
            <p className="ob-join-line">{OPEN_COPY.none}</p>
          ) : (
            <ul className="ob-open-list ob-open-wall">
              {visibleWall.map((a) => {
                const own = mineIds.has(a.id);
                const liked = likes.has(a.id);
                return (
                  <li key={a.id} className="ob-open-card">
                    <span className="ob-open-text">{a.text}</span>
                    {(a.name || def.likes) && (
                      <span className="ob-open-foot">
                        <span className="ob-open-name">{a.name ?? ""}</span>
                        {def.likes &&
                          (own || !open ? (
                            <span className="ob-open-likes">{`👍 ${a.likes}`}</span>
                          ) : (
                            <button
                              type="button"
                              className="ob-open-like"
                              aria-pressed={liked}
                              aria-label={`Like. ${a.likes} like${a.likes === 1 ? "" : "s"}.`}
                              onClick={() => toggleLike(a.id, !liked)}
                            >
                              {`👍 ${a.likes}`}
                            </button>
                          ))}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {wall.length > shown && (
            <button type="button" className="ob-join-btn" onClick={() => setShown((n) => n + WALL_PAGE)}>
              {OPEN_COPY.showMore}
            </button>
          )}
        </section>
      )}
    </div>
  );
}

/** Not used (the kind has its own LiveScreen); kept for the registry shape. */
function OpenParticipant(_props: ParticipantProps<OpenDef>) {
  return null;
}

export const openJoin: KindJoinUI<OpenDef> = {
  kind: "open",
  Participant: OpenParticipant,
  LiveScreen: OpenSession,
};
