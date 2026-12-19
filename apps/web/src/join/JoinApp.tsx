/**
 * Join page (plan 01, 3.7): one column, mobile first. The screen is derived from the
 * participant client's view, so a reload lands on the same screen.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cleanText } from "@open-board/schema/text";
import { MAX_SESSION_TITLE } from "@open-board/schema/engage/constants";
import { APP_NAME, REPO_URL } from "../config";
import type { ParticipantClient, ParticipantView } from "./client";
import type { ActivityScreen } from "./ActivityHost";
import { useActivityHost, useBackgroundUi } from "./activitySlot";
import { Reactions } from "./Reactions";
import { BadLink, Banner, Connecting, Ended, H1, Header, NameForm, SCREEN_COPY, Toast, Unreachable, Waiting } from "./screens";

export const TOAST_MS = 6000;
/** Same privacy page as the site footer. */
export const PRIVACY_URL = `${REPO_URL}/blob/main/docs/legal/PRIVACY.md`;

const ANNOUNCE: Partial<Record<ActivityScreen, string>> = { J6: "Sent", J7: "Activity closed" };

export function JoinApp({ client }: { client: ParticipantClient | null }) {
  return (
    <div className="ob-join">
      <main className="ob-join-main">{client ? <Joined client={client} /> : <BadLink />}</main>
      <footer className="ob-join-foot">
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">Privacy</a>
      </footer>
    </div>
  );
}

function Joined({ client }: { client: ParticipantClient }) {
  const ActivityHost = useActivityHost();
  const bgUi = useBackgroundUi();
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
  const bg = live && bgUi ? view.background.filter((b) => bgUi.hasScreen(b.kind)) : [];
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
  } else if (sheetItem && bgUi) {
    const { BackgroundScreen } = bgUi;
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
    // The activity chunk, or this kind's schema and UI (loaded on first use), is still on its way.
    body = !ActivityHost || view.current?.loading ? (
      <p key="loading" className="ob-join-line" role="status">{SCREEN_COPY.loading}</p>
    ) : (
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
      {header && <Header title={cleanText(view.session?.title, MAX_SESSION_TITLE) || APP_NAME} name={view.name} onName={() => setEditName(true)} />}
      {toast && <Toast>{SCREEN_COPY.restarted}</Toast>}
      <section className="ob-join-screen">{body}</section>
      {!editName && !sheetItem && bgUi && bg.length > 0 && (
        <nav className="ob-join-bgbar" aria-label="Open in the background">
          {bg.map((b) => (
            <bgUi.BackgroundButton key={b.id} client={client} item={b} onOpen={() => setSheet(b.id)} />
          ))}
        </nav>
      )}
      <div className="ob-join-sr" aria-live="polite">
        {announce}
      </div>
    </>
  );
}
