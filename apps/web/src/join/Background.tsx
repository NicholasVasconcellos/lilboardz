/** Background activities on the join page (Q&A): full screen and bar button. Loaded with the activity chunk. */
import { useEffect, useState } from "react";
import { parseDef } from "@open-board/schema/engage";
import { joinKinds } from "../engage/kinds/join";
import type { ParticipantClient, ParticipantView } from "./client";
import { H1 } from "./screens";

type BgItem = ParticipantView["background"][number];

/** A background activity's full screen, with "Back" when opened from the bar. */
export function BackgroundScreen({ client, view, item, onBack, onChangeName }: { client: ParticipantClient; view: ParticipantView; item: BgItem; onBack?(): void; onChangeName(): void }) {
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
export function BackgroundButton({ client, item, onOpen }: { client: ParticipantClient; item: BgItem; onOpen(): void }) {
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

export const backgroundUi = {
  hasScreen: (kind: string) => !!joinKinds.get(kind)?.Screen,
  BackgroundScreen,
  BackgroundButton,
};
export type BackgroundUi = typeof backgroundUi;
