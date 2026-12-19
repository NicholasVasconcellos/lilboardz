/**
 * UI registry types for activity kinds (plan 01, 7.1). Three registries:
 *   join.ts   participant components (join page and participant panel; no app imports)
 *   canvas.ts card drawers (board canvas and SVG export)
 *   editor.ts editor forms (app side panel)
 */
import type React from "react";
import type { EngageDoc } from "@open-board/schema/engage/doc";
import type { ResponseEnvelope } from "@open-board/schema/engage/types";
import type { EngageHostApi } from "../hostTypes";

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

/** What a kind's whole-screen participant UI gets (quiz, leaderboard, open-ended). */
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
  color: string;
  online: boolean;
  /** Whether a write reaches a peer now: unlike `online`, no grace period after peers drop. */
  connected(): boolean;
  hostSeen: boolean;
  /** The engage doc. Write only this participant's own entries, through the schema helpers (open-ended); else use `send`. */
  engage: EngageDoc;
  /** Write this participant's answer. Throws when it can't. */
  send(data: unknown): void;
  heading(text: string): React.ReactNode;
  /** Screen changes for announcements and the reactions footer: J5 answering, J6 sent, J7 closed. */
  onScreen?(screen: "J5" | "J6" | "J7"): void;
}

/** Props of a kind's full participant screen (kinds that write the doc themselves, like Q&A). */
export interface JoinScreenProps<D = any> {
  engage: EngageDoc;
  activityId: string;
  def: D;
  participantKey: string;
  /** Participant name (null = none set). */
  name: string | null;
  color: string;
  online: boolean;
  /** Renders the screen heading (an `<h1>` on the join page). */
  heading(text: string): React.ReactNode;
  /** Ask for a name ("Add your name"). Omitted: no link. */
  onChangeName?(): void;
}

export interface KindJoinUI<D = any, R = any, S = any> {
  kind: string;
  Participant: React.FC<ParticipantProps<D, R>>;
  /** Optional: replaces the generic answer / Send / results flow with the kind's own screens (quiz, leaderboard, open-ended). */
  LiveScreen?: React.FC<KindScreenProps<D, S>>;
  /** A question to confirm before Send ("20 points are left. Send anyway?"), or null to send at once. */
  confirmSend?(def: D, value: R): string | null;
  /** `mine`: this participant's latest sent answer (raw; parse before use), or null. */
  ParticipantResults?: React.FC<{ def: D; results: S; media?: EngageMediaSource; mine?: unknown }>;
  /** Full screen instead of Participant + Send (the kind writes through `engage`). Used for background activities. */
  Screen?: React.FC<JoinScreenProps<D>>;
  /** Button text and badge for a background activity on the join page. */
  backgroundLabel?: string;
  badge?(engage: EngageDoc, activityId: string): { count: number; dot: boolean } | null;
  /** Optional: this participant's own sent answer on the sent (J6) and closed (J7) screens (ranking: their order). */
  ParticipantSent?: React.FC<ParticipantSentProps<D>>;
  /** Optional: a notice at the top of the sent screen (J6), e.g. the matrix "2 new items to place" banner. */
  SentNotice?: React.FC<ParticipantSentProps<D>>;
}

/** Props of a kind's own-answer view on the sent and closed screens. */
export interface ParticipantSentProps<D = any> {
  def: D;
  /** This participant's latest sent answer (raw; parse before use). */
  mine: unknown;
  state: "open" | "closed";
  /** The core shows "Change answer" while open. */
  canChange: boolean;
  /** Same as the Participant's `seed` (local draft key). */
  seed?: string;
  /** Opens the answer form again, like "Change answer" (only given while that is possible). */
  onChange?(): void;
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
  /** Results are hidden from the audience (only for kinds with `drawsHidden`). */
  hidden?: boolean;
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
   * Optional screen reader description of the card (the hidden description slot). Without it the
   * app uses label, title and `summary`. `hidden`: results hidden from the audience.
   */
  describe?(def: D, results: S | null, hidden: boolean): string;
  /** Draw the body also while results are hidden (`env.hidden`); otherwise the card says "Results hidden". */
  drawsHidden?: boolean;
  /** Footer line instead of the answer count (results present). */
  footer?(def: D, results: S | null): string;
  /**
   * Optional hover focus (board overlay, same page coordinates as `drawCard`). Called while the
   * pointer is over the card body with results shown; returns false when nothing is focused.
   */
  drawHover?(ctx: CanvasRenderingContext2D, def: D, results: S, env: CardEnv, point: { x: number; y: number }): boolean;
  /**
   * Optional pinned focus for touch and keyboard (no hover): with the card selected, keys
   * 1 to 9 / 0 or a tap on an item pin it. Local UI state, never synced.
   */
  pin?: KindPinUI<D, S>;
}

export interface KindPinUI<D = any, S = any> {
  /** Items that can be pinned, by index 0..count-1 (key 1 = index 0, key 0 = index 9). */
  count(def: D, results: S): number;
  /** Item under a point (same page coordinates as `drawCard`), or null. */
  at(def: D, results: S, env: CardEnv, point: { x: number; y: number }): number | null;
  /** Draw item `index` focused, like `drawHover`. False when there is nothing to draw. */
  draw(ctx: CanvasRenderingContext2D, def: D, results: S, env: CardEnv, index: number): boolean;
  /** Plain text for screen readers, e.g. "3. Dark mode · Effort 62 · Impact 80 · 12 answers". */
  label(def: D, results: S, index: number): string;
}

/** Props of a kind's manage panel (app side panel; the live engage doc comes from `host.liveDoc()`). */
export interface KindManageProps {
  host: EngageHostApi;
  /** Activity shape id. */
  id: string;
  /** The card's (board) def, parsed. */
  def: any;
  /** Write a new board def (one undo step). */
  setDef(def: any): void;
  /** This board user's key (host asks with it when the kind allows). */
  meKey: string;
  me: { name: string; color: string };
  toast(msg: string): void;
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
  /**
   * Block Start with a short reason while the form holds an invalid edit it didn't save
   * (null clears). Cleared when the editor closes.
   */
  setNotReady?(reason: string | null): void;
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
  /** Card id and host, so a kind can act on the live session first (Q&A stamps before review on). */
  activityId?: string;
  host?: EngageHostApi;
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
  /** Side panel for running the activity (Q&A questions). Opened from the card bar. */
  Manage?: React.FC<KindManageProps>;
  /** Card bar button text for `Manage`, plus an optional badge from the card's results. */
  manageLabel?: string;
  manageBadge?(results: unknown): number;
  /** One quick facilitator op on the card bar (Q&A "Next question"), shown only while this tab hosts. */
  barAction?: {
    label: string;
    payload: { op: string };
    /** From the card's results snapshot; false disables the button. */
    enabled(results: unknown): boolean;
  };
  /** Optional facilitator review dialog (open-ended: every answer, hide/show, add as sticky). */
  Review?: React.FC<ReviewProps>;
  /** Menu label that opens Review ("Review answers"). */
  reviewLabel?: string;
  /**
   * Card height the def needs (ranking: grows with the item count). When an edit changes it, a
   * shorter card grows to it in the same undo step; a card is never shrunk.
   */
  minHeight?(def: D): number;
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
