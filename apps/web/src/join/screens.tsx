/**
 * Join page screens (plan 01, 3.7). Copy is exact; every screen has one <h1>, which
 * takes focus when the screen mounts. All text is rendered as React text nodes.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MAX_PARTICIPANT_NAME } from "@open-board/schema/engage/constants";
import { initials } from "../sync/presence";
import { cleanName } from "./identity";

export const SCREEN_COPY = {
  badLinkTitle: "This join link is not valid",
  badLink: "Ask the host for a new link, or scan the QR code again.",
  connecting: "Connecting",
  loading: "Loading…",
  slow: "Still looking for the session. Check your connection.",
  unreachableTitle: "Can't reach this session",
  unreachable:
    "The host may have ended it, or your network blocks direct connections. Try another network (for example mobile data instead of office Wi-Fi) and try again.",
  tryAgain: "Try again",
  nameTitle: "What's your name?",
  yourName: "Your name",
  nameLabel: "Name",
  nameHelp: "The host sees this name next to your answers.",
  continue: "Continue",
  nameError: "Enter a name",
  removeName: "Remove name",
  cancel: "Cancel",
  waitingTitle: "You're in",
  waiting: "Waiting for the host to start an activity.",
  endedTitle: "This session has ended",
  ended: "Thanks for joining.",
  offline: "You're offline. Your answer is saved and will be sent when you're back online.",
  hostAway: "Waiting for the host to come back.",
  restarted: "The host restarted this activity. Please answer again.",
} as const;

/** The screen's heading. Focused on mount, so each screen change moves focus here. */
export function H1({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1} className="ob-join-h1">
      {children}
    </h1>
  );
}

export function BadLink() {
  return (
    <>
      <H1>{SCREEN_COPY.badLinkTitle}</H1>
      <p>{SCREEN_COPY.badLink}</p>
    </>
  );
}

export function Connecting({ slow }: { slow: boolean }) {
  return (
    <>
      <div className="ob-join-spinner" aria-hidden="true" />
      <H1>{SCREEN_COPY.connecting}</H1>
      {slow && <p>{SCREEN_COPY.slow}</p>}
    </>
  );
}

export function Unreachable({ onRetry }: { onRetry(): void }) {
  return (
    <>
      <H1>{SCREEN_COPY.unreachableTitle}</H1>
      <p>{SCREEN_COPY.unreachable}</p>
      <button type="button" className="ob-join-btn ob-join-primary" onClick={onRetry}>
        {SCREEN_COPY.tryAgain}
      </button>
    </>
  );
}

/** J3, and "Your name" from the header (edit: adds "Remove name" and "Cancel"). */
export function NameForm(props: {
  initial: string | null;
  edit?: boolean;
  onSubmit(name: string): void;
  onRemove?(): void;
  onCancel?(): void;
}) {
  const id = useId();
  const [value, setValue] = useState(props.initial ?? "");
  const [error, setError] = useState(false);
  return (
    <form
      className="ob-join-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const name = cleanName(value);
        if (!name) {
          setError(true);
          return;
        }
        props.onSubmit(name);
      }}
    >
      <H1>{props.edit ? SCREEN_COPY.yourName : SCREEN_COPY.nameTitle}</H1>
      <label htmlFor={id}>{SCREEN_COPY.nameLabel}</label>
      <input
        id={id}
        className="ob-join-input"
        type="text"
        autoComplete="nickname"
        maxLength={MAX_PARTICIPANT_NAME}
        enterKeyHint="done"
        value={value}
        aria-invalid={error || undefined}
        aria-describedby={`${id}-help${error ? ` ${id}-err` : ""}`}
        onChange={(e) => {
          setValue(e.target.value);
          if (error) setError(false);
        }}
      />
      <p id={`${id}-help`} className="ob-join-help">
        {SCREEN_COPY.nameHelp}
      </p>
      {error && (
        <p id={`${id}-err`} className="ob-join-error" role="alert">
          {SCREEN_COPY.nameError}
        </p>
      )}
      <button type="submit" className="ob-join-btn ob-join-primary">
        {SCREEN_COPY.continue}
      </button>
      {props.edit && props.onRemove && (
        <button type="button" className="ob-join-btn" onClick={props.onRemove}>
          {SCREEN_COPY.removeName}
        </button>
      )}
      {props.edit && props.onCancel && (
        <button type="button" className="ob-join-btn" onClick={props.onCancel}>
          {SCREEN_COPY.cancel}
        </button>
      )}
    </form>
  );
}

export function Waiting({ children }: { children?: ReactNode }) {
  return (
    <>
      <H1>{SCREEN_COPY.waitingTitle}</H1>
      <p>{SCREEN_COPY.waiting}</p>
      {children}
    </>
  );
}

export function Ended() {
  return (
    <>
      <H1>{SCREEN_COPY.endedTitle}</H1>
      <p>{SCREEN_COPY.ended}</p>
    </>
  );
}

/** Header on J4 to J7: session title and the name button. */
export function Header({ title, name, onName }: { title: string; name: string | null; onName(): void }) {
  return (
    <header className="ob-join-header">
      <span className="ob-join-title">{title}</span>
      <button type="button" className="ob-join-avatar" aria-label={SCREEN_COPY.yourName} title={SCREEN_COPY.yourName} onClick={onName}>
        {name ? (
          <span aria-hidden="true">{initials(name)}</span>
        ) : (
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22">
            <circle cx="12" cy="8.5" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M4.5 20c1.2-3.8 4-5.5 7.5-5.5s6.3 1.7 7.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        )}
      </button>
    </header>
  );
}

export function Banner({ children }: { children: ReactNode }) {
  return (
    <div className="ob-join-banner" role="status">
      {children}
    </div>
  );
}

export function Toast({ children }: { children: ReactNode }) {
  return (
    <div className="ob-join-toast" role="status">
      {children}
    </div>
  );
}
