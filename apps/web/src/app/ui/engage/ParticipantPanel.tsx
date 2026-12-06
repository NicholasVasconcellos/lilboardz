/**
 * "Answer here" side panel (plan 01, 3.6): a board member answers like a phone would.
 * Renders the join page's ActivityHost, connected to the engage doc as a participant with
 * the per-browser participant key for this engage id (never the board user key). The name
 * is prefilled from the board user and can be edited here only. The panel follows the
 * session's current activity.
 *
 * Default export so the app can lazy-load it. Imports stay minimal: the join modules and icons.
 */
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ParticipantClient, type ParticipantView } from "../../../join/client";
import { ActivityHost } from "../../../join/ActivityHost";
import { cleanName } from "../../../join/identity";
import { SCREEN_COPY } from "../../../join/screens";
import { Icon } from "../icons";

export interface ParticipantPanelProps {
  engageId: string;
  /** Prefill for the participant name (board user name). */
  userName: string;
  userColor: string;
  onClose(): void;
}

const TITLE = "Answer here";

export default function ParticipantPanel({ engageId, userName, onClose }: ParticipantPanelProps) {
  const ref = useRef<HTMLElement>(null);
  const [client, setClient] = useState<ParticipantClient | null>(null);

  useEffect(() => {
    const c = new ParticipantClient(engageId, { name: cleanName(userName) || null, signalingEnv: import.meta.env.VITE_SIGNALING_URLS });
    setClient(c);
    return () => c.destroy();
    // The name is a prefill only: later board renames don't reset what was typed here.
  }, [engageId]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.contains(document.activeElement)) onClose();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <section ref={ref} className="ob-island ob-panel ob-panel-wide ob-engage-participant" role="dialog" aria-label={TITLE}>
      <header className="ob-panel-head">
        <h2>{TITLE}</h2>
        <button className="ob-btn ob-btn-sm" aria-label={`Close ${TITLE}`} onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </header>
      {client && <PanelBody client={client} />}
    </section>
  );
}

function PanelBody({ client }: { client: ParticipantClient }) {
  const view = useSyncExternalStore(client.subscribe, client.getView) as ParticipantView;
  const id = useId();
  const [name, setName] = useState(view.name ?? "");
  const commit = () => {
    const n = cleanName(name);
    if (n !== (view.name ?? "")) client.setName(n || null);
    setName(n);
  };

  let body: ReactNode;
  if (view.phase === "connecting") body = <p>{SCREEN_COPY.connecting}</p>;
  else if (view.phase === "unreachable")
    body = (
      <>
        <h3>{SCREEN_COPY.unreachableTitle}</h3>
        <button className="ob-btn" onClick={() => client.retry()}>
          {SCREEN_COPY.tryAgain}
        </button>
      </>
    );
  else if (view.phase === "ended") body = <h3>{SCREEN_COPY.endedTitle}</h3>;
  else if (view.phase === "waiting") body = <p>{SCREEN_COPY.waiting}</p>;
  else if (view.phase === "activity" && view.needsName) body = <p role="alert">{SCREEN_COPY.nameError}</p>;
  else body = <ActivityHost client={client} view={view} heading={(t) => <h3 className="ob-engage-q">{t}</h3>} />;

  return (
    <div className="ob-engage-participant-body">
      <label htmlFor={id}>{SCREEN_COPY.nameLabel}</label>
      <input
        id={id}
        className="ob-input"
        autoComplete="nickname"
        maxLength={32}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
      {!view.online && <p role="status">{SCREEN_COPY.offline}</p>}
      {body}
    </div>
  );
}
