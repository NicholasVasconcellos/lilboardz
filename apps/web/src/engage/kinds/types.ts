/**
 * UI registry types for activity kinds (plan 01, 7.1). Three registries:
 *   join.ts   participant components (join page and participant panel; no app imports)
 *   canvas.ts card drawers (board canvas and SVG export)
 *   editor.ts editor forms (app side panel)
 */
import type React from "react";
import type { EngageDoc, ResponseEnvelope } from "@open-board/schema/engage";

/** Media in the engage doc (pin pictures): raw values, the reader checks them. */
export interface EngageMediaSource {
  get(id: string): unknown;
  subscribe(l: () => void): () => void;
}

export interface ParticipantProps<D = any, R = any> {
  /** Engage doc media (optional: only kinds with pictures read it). */
  media?: EngageMediaSource;
  def: D;
  /** Current value (null = nothing valid yet). */
  value: R | null;
  /** Report the value; null means "not valid yet" (Send stays disabled). Never write to the doc. */
  onChange(v: R | null): void;
  disabled: boolean;
  /** Stable per participant, activity and revision (per-person shuffles, saved drafts). */
  seed?: string;
}

/** What a kind's whole-screen participant UI gets (quiz, leaderboard). */
export interface KindScreenProps<D = any, S = any> {
  def: D;
  activityId: string;
  state: "open" | "closed";
  hidden: boolean;
  revision: number;
  openedAt: number;
  revealed: boolean;
  /** Joined while this open phase was already running. */
  late: boolean;
  /** This participant's entries for the current revision. */
  mine: Array<{ key: string; env: ResponseEnvelope }>;
  /** Own copy's aggregate of the current activity (null when hidden or none yet). */
  results: S | null;
  name: string | null;
  participantKey: string;
  online: boolean;
  hostSeen: boolean;
  /** Read-only access to the engage doc (stamps, other activities). Never write to it. */
  engage: EngageDoc;
  /** Write this participant's answer. Throws when it can't. */
  send(data: unknown): void;
  heading(text: string): React.ReactNode;
  /** Screen changes for announcements and the reactions footer: J5 answering, J6 sent, J7 closed. */
  onScreen?(screen: "J5" | "J6" | "J7"): void;
}

/**
 * Props of a kind that runs its own participant screen (several answers, remove, likes):
 * it writes to the engage doc itself, through the schema helpers.
 */
export interface SessionProps<D = any> {
  def: D;
  activityId: string;
  engage: EngageDoc;
  me: { key: string; name: string | null; color: string };
  state: "open" | "closed";
  /** Results hidden from the audience. */
  hidden: boolean;
  online: boolean;
  /** Renders the screen heading (an `<h1>` on the join page). */
  heading(text: string): React.ReactNode;
}

export interface KindJoinUI<D = any, R = any, S = any> {
  kind: string;
  Participant: React.FC<ParticipantProps<D, R>>;
  /** Optional: replaces the generic answer / Send / results flow with the kind's own screens. */
  Screen?: React.FC<KindScreenProps<D, S>>;
  /** Optional: replaces the send / sent / closed screens with the kind's own (open-ended). */
  Session?: React.FC<SessionProps<D>>;
  /** `mine`: this participant's latest sent answer (raw; parse before use), or null. */
  ParticipantResults?: React.FC<{ def: D; results: S; media?: EngageMediaSource; mine?: unknown }>;
}

export interface CardEnv {
  /** Body box in canvas px (already transformed). */
  x: number;
  y: number;
  w: number;
  h: number;
  zoom: number;
  ink: string;
  accent: string;
  muted: string;
  font(px: number, bold?: boolean): string;
  /** Activity shape id (per-card state such as animations). */
  id?: string;
  /** Live canvas: animations may run. Off for exports. */
  animate?: boolean;
  /** Card state; draft when there are no results. */
  state?: "draft" | "open" | "closed";
}

export interface KindCanvasUI<D = any, S = any> {
  kind: string;
  /** Body area only. `results = null` draws the empty preview. */
  drawCard(ctx: CanvasRenderingContext2D, def: D, results: S | null, env: CardEnv): void;
  /** Escaped SVG markup for the body area. */
  cardSvg(def: D, results: S | null, env: CardEnv): string;
  /** One line, for the Engage panel list. */
  summary(def: D, results: S | null): string;
  /**
   * Optional hover focus (board overlay, same page coordinates as `drawCard`). Called while the
   * pointer is over the card body with results shown; returns false when nothing is focused.
   */
  drawHover?(ctx: CanvasRenderingContext2D, def: D, results: S, env: CardEnv, point: { x: number; y: number }): boolean;
}

/** What a kind's editor form may know about its card (optional; older forms ignore it). */
export interface KindEditorCtx {
  cardId: string;
  state: "draft" | "open" | "closed";
  respondents: number;
  /** Clear all answers (only when stopped). */
  reset(): void;
  /** Ask the user to confirm (app dialog). */
  confirm(message: string, confirmLabel: string, onConfirm: () => void): void;
}

export interface ReviewProps {
  /** The board editor (app side); typed loosely so this file stays free of app imports. */
  editor: any;
  host: any;
  shapeId: string;
  onClose(): void;
}

export interface KindEditorProps<D = any> {
  def: D;
  onChange(def: D): void;
  /** The activity has answers (open, or stopped with answers): only `liveFields` edits are safe. */
  locked?: boolean;
  /** The card's parsed results data, when any (word cloud Words list). */
  results?: unknown;
  /** Card context (optional; most forms ignore it). */
  ctx?: KindEditorCtx;
}

export interface KindEditorUI<D = any> {
  kind: string;
  icon: React.ReactNode;
  description: string;
  /** Fields below the common ones. */
  Editor: React.FC<KindEditorProps<D>>;
  /** Common switches this kind fixes (quiz: always named, presenter never answers). */
  hideCommon?: ReadonlyArray<"anonymous" | "hideResults" | "presenterCanAnswer">;
  /** Label of the title field (default "Question"). */
  titleLabel?: string;
  /** Optional facilitator review dialog (open-ended: every answer, hide/show, add as sticky). */
  Review?: React.FC<ReviewProps>;
  /** Menu label that opens Review ("Review answers"). */
  reviewLabel?: string;
}

/** A tiny keyed registry. register() returns unregister. */
export function makeUiRegistry<T extends { kind: string }>() {
  const m = new Map<string, T>();
  return {
    register(ui: T): () => void {
      m.set(ui.kind, ui);
      return () => {
        if (m.get(ui.kind) === ui) m.delete(ui.kind);
      };
    },
    get(kind: unknown): T | undefined {
      return typeof kind === "string" ? m.get(kind) : undefined;
    },
    list(): T[] {
      return [...m.values()];
    },
  };
}
