/**
 * Q&A join-page registry entry (plan 09, 3.4). The screen itself (./JoinScreen.tsx) is loaded
 * on demand so the join entry stays within its size budget; the badge is tiny and static.
 * Must not import anything under src/app/.
 */
import { createElement, useEffect, useState } from "react";
import { qaLive } from "@open-board/schema/engage/qaDoc";
import { type EngageDoc } from "@open-board/schema/engage/doc";
import { type QaDef } from "@open-board/schema/engage/qa";
import type { JoinScreenProps, KindJoinUI } from "../types";

type ScreenModule = typeof import("./JoinScreen");
let loaded: ScreenModule | null = null;
let loading: Promise<ScreenModule> | null = null;

/** Load the screen module (once). Tests await it so the screen renders synchronously. */
export function loadQaScreen(): Promise<ScreenModule> {
  loading ??= import("./JoinScreen").then((m) => (loaded = m));
  return loading;
}

/** Renders the screen when loaded; starts loading and shows the heading meanwhile. */
function QaScreen(props: JoinScreenProps<QaDef>) {
  const [, setReady] = useState(!!loaded);
  useEffect(() => {
    if (loaded) return;
    let live = true;
    void loadQaScreen().then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  if (!loaded) return <>{props.heading(props.def.title)}</>;
  return createElement(loaded.QaJoinScreen, props);
}

/** Live question count and "something is shown" dot for the join page's background bar. */
export function qaBadge(engage: EngageDoc, id: string): { count: number; dot: boolean } | null {
  const s = qaLive(engage, id);
  if (!s) return null;
  return { count: s.pub.hideResults ? 0 : s.questions.filter((q) => q.status === "live").length, dot: s.current !== null };
}

/** Not used: Q&A has its own Screen (the shell never shows Participant for it). */
function QaParticipant() {
  return null;
}

export const qaJoin: KindJoinUI<QaDef> = {
  kind: "qa",
  Participant: QaParticipant,
  Screen: QaScreen,
  backgroundLabel: "Q&A",
  badge: qaBadge,
};
