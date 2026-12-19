/**
 * The current activity on a participant's device (plan 01, 3.7 J5 to J7). Used by the
 * join page and by the board's participant panel.
 *
 * The kind's `Participant` component never writes to the doc: it reports a value with
 * `onChange`, and this component owns Send. Everything is rendered as React text nodes.
 */
import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { randomId } from "@open-board/schema/ids";
import { getKind } from "@open-board/schema/engage/registry";
import { joinKinds } from "../engage/kinds/joinRegistry";
import type { ParticipantClient, ParticipantView, CurrentActivity } from "./client";
import "./activity.css";

export type ActivityScreen = "J5" | "J6" | "J7" | "unknown";

export const COPY = {
  anonymous: "Your answer is anonymous.",
  answeringAs: "Answering as",
  change: "Change",
  send: "Send",
  sent: "Sent",
  changeAnswer: "Change answer",
  hostWillShow: "The host will show the results.",
  closed: "This activity is closed.",
  closedOffline: "This activity closed while you were offline. Your answer may not be counted.",
  unknownTitle: "You're in",
  unknown: "This activity needs a newer version. Reload the page.",
  sendFailed: "Your answer could not be sent. Check it and try again.",
  sendAnyway: "Send anyway",
  loading: "Loading…",
  keepEditing: "Keep editing",
} as const;

export interface ActivityHostProps {
  client: ParticipantClient;
  view: ParticipantView;
  /** Renders the screen heading (an `<h1>` on the join page). Remounted on each screen change. */
  heading(text: string): ReactNode;
  /** "Change" next to "Answering as NAME". Omitted: no link. */
  onChangeName?(): void;
  /** Extra content per screen (reactions bar on J6). */
  footer?(screen: ActivityScreen): ReactNode;
  /** Called when the screen changes (live region announcements). */
  onScreen?(screen: ActivityScreen): void;
}

export function ActivityHost(props: ActivityHostProps) {
  const cur = props.view.current;
  if (!cur) return null;
  // This kind's schema and UI are fetched on first use (lazyJoin).
  if (cur.loading) return <p role="status">{COPY.loading}</p>;
  // Remount per activity and revision: a reset or a new activity starts from an empty answer.
  return <ActivityBody key={`${cur.id}|${cur.revision}`} {...props} cur={cur} />;
}

function screenOf(cur: CurrentActivity, known: boolean, answered: boolean, editing: boolean): ActivityScreen {
  if (!known) return "unknown";
  if (cur.state === "closed") return "J7";
  return answered && !editing ? "J6" : "J5";
}

function ActivityBody(props: ActivityHostProps & { cur: CurrentActivity }) {
  const ui = joinKinds.get(props.cur.kind);
  if (ui?.LiveScreen && props.cur.def) return <ScreenBody {...props} />;
  return <GenericBody {...props} />;
}

/** Kinds with their own screens (quiz, leaderboard, open-ended). */
function ScreenBody({ client, view, heading, footer, onScreen, cur }: ActivityHostProps & { cur: CurrentActivity }) {
  const Screen = joinKinds.get(cur.kind)!.LiveScreen!;
  const [screen, setScreen] = useState<ActivityScreen>(cur.state === "closed" ? "J7" : "J5");
  const report = useCallback(
    (s: "J5" | "J6" | "J7") => {
      setScreen(s);
      onScreen?.(s);
    },
    [onScreen],
  );
  return (
    <>
      <Screen
        // A new open phase (reopen without a revision bump) restarts the kind's clock and state.
        key={cur.openedAt}
        def={cur.def}
        activityId={cur.id}
        state={cur.state}
        hidden={cur.hidden}
        revision={cur.revision}
        openedAt={cur.openedAt}
        revealed={cur.revealed}
        late={cur.late}
        mine={view.mine}
        results={view.results?.data ?? null}
        name={view.name}
        participantKey={client.key}
        color={client.color}
        online={view.online}
        connected={() => client.connected()}
        hostSeen={view.hostSeen}
        engage={client.engage}
        send={(d) => client.send(d)}
        heading={heading}
        onScreen={report}
      />
      {footer?.(screen)}
    </>
  );
}

function GenericBody({ client, view, heading, onChangeName, footer, onScreen, cur }: ActivityHostProps & { cur: CurrentActivity }) {
  const ui = joinKinds.get(cur.kind);
  const def = cur.def;
  const known = !!def && !!ui;
  const answered = view.mine.length > 0;
  const [editing, setEditing] = useState(false);
  /** Multi-answer kinds: the item "Change answer" replaces (a new id would add an answer). */
  const [editItem, setEditItem] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState<unknown>(null);
  const [error, setError] = useState(false);
  // The kind's "Send anyway?" question (ui.confirmSend) while it is shown; Send gets focus back on cancel.
  const [confirm, setConfirm] = useState<string | null>(null);
  const refocusSend = useRef(false);
  const screen = screenOf(cur, known, answered, editing);

  useEffect(() => {
    onScreen?.(screen);
  }, [screen, onScreen]);

  if (known && ui.Screen) {
    const Screen = ui.Screen;
    return (
      <Fragment key="screen">
        <Screen
          engage={client.engage}
          activityId={cur.id}
          def={def}
          participantKey={client.key}
          name={view.name}
          color={client.color}
          online={view.online}
          heading={heading}
          onChangeName={onChangeName}
        />
        {footer?.(screen)}
      </Fragment>
    );
  }

  if (screen === "unknown" || !def || !ui) {
    return (
      <Fragment key="unknown">
        {heading(COPY.unknownTitle)}
        <p>{COPY.unknown}</p>
        {footer?.(screen)}
      </Fragment>
    );
  }

  const { Participant, ParticipantResults } = ui;
  const data = view.results?.data ?? null;
  const media = client.media;
  const results =
    !cur.hidden && ParticipantResults && data !== null && data !== undefined ? (
      <div className="ob-join-results-box">
        <ParticipantResults def={def} results={data} media={media} mine={view.mine[view.mine.length - 1]?.env.data ?? null} />
      </div>
    ) : null;
  const seed = `${client.key}|${cur.id}|${cur.revision}`;
  const mine = view.mine[view.mine.length - 1]?.env.data ?? null;
  const canEdit = cur.canChange && cur.state === "open";
  const startChange = () => {
    const kind = getKind(cur.kind);
    const last = view.mine[view.mine.length - 1];
    const parsed = kind?.response.safeParse(last?.env.data);
    setEditItem(cur.multi && last?.key.startsWith(`${client.key}|`) ? last.key.slice(client.key.length + 1) : undefined);
    setDraft(parsed?.success ? parsed.data : null);
    setError(false);
    setEditing(true);
  };
  // The kind's view of this participant's own sent answer (J6 / J7), when it has one.
  const Sent = ui.ParticipantSent;
  const Notice = ui.SentNotice;
  const sent =
    Sent && answered ? (
      <Sent def={def} mine={view.mine[view.mine.length - 1]?.env.data ?? null} state={cur.state} canChange={cur.canChange} />
    ) : null;

  if (screen === "J7") {
    return (
      <Fragment key="J7">
        {heading(def.title)}
        <p className="ob-join-line">{COPY.closed}</p>
        {view.closedOffline && <p className="ob-join-line ob-join-warn">{COPY.closedOffline}</p>}
        {sent}
        {results}
        {footer?.(screen)}
      </Fragment>
    );
  }

  if (screen === "J6") {
    return (
      <Fragment key="J6">
        <div className="ob-join-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="40" height="40">
            <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {heading(COPY.sent)}
        {Notice && answered && (
          <Notice def={def} mine={mine} state={cur.state} canChange={cur.canChange} seed={seed} onChange={canEdit ? startChange : undefined} />
        )}
        {canEdit && (
          <button type="button" className="ob-join-btn" onClick={startChange}>
            {COPY.changeAnswer}
          </button>
        )}
        {cur.hidden ? <p className="ob-join-line">{COPY.hostWillShow}</p> : results}
        {sent}
        {footer?.(screen)}
      </Fragment>
    );
  }

  const send = (confirmed = false) => {
    if (draft === null) return;
    const question = confirmed ? null : ui.confirmSend?.(def, draft);
    if (question) {
      setConfirm(question);
      return;
    }
    setConfirm(null);
    try {
      client.send(draft, cur.multi ? (editing && editItem) || randomId(12) : undefined);
      setEditing(false);
      setEditItem(undefined);
      setError(false);
    } catch {
      setError(true);
    }
  };

  return (
    <Fragment key="J5">
      {heading(def.title)}
      <div className="ob-join-kind">
        <Participant def={def} value={draft} onChange={(v) => {
          setDraft(v ?? null);
          setConfirm(null);
        }} disabled={false} media={media} seed={seed} />
      </div>
      <p className="ob-join-line">
        {def.anonymous ? (
          COPY.anonymous
        ) : (
          <>
            {COPY.answeringAs} {view.name}
            {onChangeName && (
              <>
                {" "}
                <button type="button" className="ob-join-link" onClick={onChangeName}>
                  {COPY.change}
                </button>
              </>
            )}
          </>
        )}
      </p>
      {error && (
        <p className="ob-join-error" role="alert">
          {COPY.sendFailed}
        </p>
      )}
      {confirm !== null ? (
        <SendConfirm
          question={confirm}
          onSend={() => send(true)}
          onCancel={() => {
            refocusSend.current = true;
            setConfirm(null);
          }}
        />
      ) : (
        <button
          type="button"
          className="ob-join-btn ob-join-primary"
          disabled={draft === null}
          onClick={() => send()}
          ref={(el) => {
            if (el && refocusSend.current) {
              refocusSend.current = false;
              el.focus();
            }
          }}
        >
          {COPY.send}
        </button>
      )}
      {footer?.(screen)}
    </Fragment>
  );
}

/** Inline "Send anyway?" step (kind's `confirmSend`). Focus moves to Send anyway; Escape cancels. */
function SendConfirm({ question, onSend, onCancel }: { question: string; onSend(): void; onCancel(): void }) {
  const sendRef = useRef<HTMLButtonElement>(null);
  const qId = useId();
  useEffect(() => sendRef.current?.focus(), []);
  return (
    <div
      className="ob-join-confirm"
      role="alertdialog"
      aria-labelledby={qId}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <p id={qId} className="ob-join-line">
        {question}
      </p>
      <button type="button" ref={sendRef} className="ob-join-btn ob-join-primary" onClick={onSend}>
        {COPY.sendAnyway}
      </button>
      <button type="button" className="ob-join-btn" onClick={onCancel}>
        {COPY.keepEditing}
      </button>
    </div>
  );
}
export { backgroundUi } from "./Background";
