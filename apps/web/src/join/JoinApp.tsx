/**
 * Join page (plan 01, 3.7): one column, mobile first. The screen is derived from the
 * participant client's view, so a reload lands on the same screen.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { APP_NAME } from "../config";
import type { ParticipantClient, ParticipantView } from "./client";
import { ActivityHost, type ActivityScreen } from "./ActivityHost";
import { parseDef } from "@open-board/schema/engage";
import { joinKinds } from "../engage/kinds/join";
import { Reactions } from "./Reactions";
import { BadLink, Banner, Connecting, Ended, H1, Header, NameForm, SCREEN_COPY, Toast, Unreachable, Waiting } from "./screens";

export const TOAST_MS = 6000;

const ANNOUNCE: Partial<Record<ActivityScreen, string>> = { J6: "Sent", J7: "Activity closed" };

export function JoinApp({ client }: { client: ParticipantClient | null }) {
  return (
    <div className="ob-join">
      <main className="ob-join-main">{client ? <Joined client={client} /> : <BadLink />}</main>
    </div>
  );
}

function Joined({ client }: { client: ParticipantClient }) {
  const view = useSyncExternalStore(client.subscribe, client.getView) as ParticipantView;
  const [editName, setEditName] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [toast, setToast] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  const restarts = useRef(view.restarts);

  // Reset while following the activity: toast, and the activity host remounts empty (J5 once open).
  useEffect(() => {
    if (view.restarts === restarts.current) return;
    restarts.current = view.restarts;
    setToast(true);
    const t = setTimeout(() => setToast(false), TOAST_MS);
    return () => clearTimeout(t);
  }, [view.restarts]);

  useEffect(() => {
    if (view.phase === "ended") setAnnounce(SCREEN_COPY.endedTitle);
  }, [view.phase]);

  const onScreen = useCallback((s: ActivityScreen) => {
    const text = ANNOUNCE[s];
    if (text) setAnnounce(text);
  }, []);

  const live = view.phase === "waiting" || view.phase === "activity" || view.phase === "closed";
  // Background activities (Q&A): the main screen while waiting, else a button that opens a sheet.
  const bg = live ? view.background.filter((b) => joinKinds.get(b.kind)?.Screen) : [];
  const sheetItem = bg.find((b) => b.id === sheet) ?? (view.phase === "waiting" ? bg[0] : undefined);
  const reactionsOn = !!view.session?.reactions;
  const reactions = reactionsOn ? <Reactions onReact={(e) => client.react(e)} /> : null;

  let body: ReactNode;
  let header = false;
  if (editName) {
    body = (
      <NameForm
        key="name-edit"
        edit
        initial={view.name}
        onSubmit={(n) => {
          client.setName(n);
          setEditName(false);
        }}
        onRemove={() => {
          client.setName(null);
          setEditName(false);
        }}
        onCancel={() => setEditName(false)}
      />
    );
  } else if (view.phase === "connecting") {
    body = <Connecting key="J1" slow={view.slow} />;
  } else if (view.phase === "unreachable") {
    body = <Unreachable key="J2" onRetry={() => client.retry()} />;
  } else if (view.phase === "ended") {
    body = <Ended key="J8" />;
  } else if (sheetItem) {
    header = true;
    body = (
      <BackgroundScreen key={`bg-${sheetItem.id}`} client={client} view={view} item={sheetItem} onChangeName={() => setEditName(true)}
        onBack={view.phase === "waiting" ? undefined : () => setSheet(null)} />
    );
  } else if (view.phase === "waiting") {
    header = true;
    body = <Waiting key="J4">{reactions}</Waiting>;
  } else if (view.phase === "activity" && view.needsName) {
    body = <NameForm key="J3" initial={null} onSubmit={(n) => client.setName(n)} />;
  } else {
    header = true;
    body = (
      <ActivityHost
        client={client}
        view={view}
        heading={(t) => <H1>{t}</H1>}
        onChangeName={() => setEditName(true)}
        footer={(s) => (s === "J6" || s === "unknown" ? reactions : null)}
        onScreen={onScreen}
      />
    );
  }

  return (
    <>
      {live && !view.online && <Banner>{SCREEN_COPY.offline}</Banner>}
      {live && view.online && !view.hostSeen && <Banner>{SCREEN_COPY.hostAway}</Banner>}
      {header && <Header title={view.session?.title || APP_NAME} name={view.name} onName={() => setEditName(true)} />}
      {toast && <Toast>{SCREEN_COPY.restarted}</Toast>}
      <section className="ob-join-screen">{body}</section>
      {!editName && !sheetItem && bg.length > 0 && (
        <nav className="ob-join-bgbar" aria-label="Open in the background">
          {bg.map((b) => (
            <BackgroundButton key={b.id} client={client} item={b} onOpen={() => setSheet(b.id)} />
          ))}
        </nav>
      )}
      <div className="ob-join-sr" aria-live="polite">
        {announce}
      </div>
    </>
  );
}

type BgItem = ParticipantView["background"][number];

/** A background activity's full screen, with "Back" when opened from the bar. */
function BackgroundScreen({ client, view, item, onBack, onChangeName }: { client: ParticipantClient; view: ParticipantView; item: BgItem; onBack?(): void; onChangeName(): void }) {
  const ui = joinKinds.get(item.kind);
  const pub = client.engage.activity(item.id);
  const def = pub ? parseDef(pub.def) : null;
  if (!ui?.Screen || !def) return null;
  const Screen = ui.Screen;
  return (
    <>
      {onBack && (
        <button type="button" className="ob-join-link ob-join-back" onClick={onBack}>
          Back
        </button>
      )}
      <Screen
        engage={client.engage}
        activityId={item.id}
        def={def}
        participantKey={client.key}
        name={view.name}
        color={client.color}
        online={view.online}
        heading={(t) => <H1>{t}</H1>}
        onChangeName={onChangeName}
      />
    </>
  );
}

/** Bar button for a background activity: label, live count, dot when something is shown. */
function BackgroundButton({ client, item, onOpen }: { client: ParticipantClient; item: BgItem; onOpen(): void }) {
  const ui = joinKinds.get(item.kind);
  const read = () => {
    try {
      return ui?.badge?.(client.engage, item.id) ?? null;
    } catch {
      return null;
    }
  };
  const [badge, setBadge] = useState(read);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = client.engage.subscribe(() => {
      clearTimeout(t);
      t = setTimeout(() => setBadge(read()), 250);
    });
    return () => {
      off();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, item.id]);
  const label = ui?.backgroundLabel ?? item.title;
  return (
    <button type="button" className="ob-join-btn ob-join-bgbtn" onClick={onOpen} aria-label={`${label}${badge ? `, ${badge.count} questions${badge.dot ? ", one is being answered now" : ""}` : ""}`}>
      {label}
      {badge && <span className="ob-join-bgcount">{badge.count}</span>}
      {badge?.dot && <span className="ob-join-bgdot" aria-hidden="true" />}
    </button>
  );
}
