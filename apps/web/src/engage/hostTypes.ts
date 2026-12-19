/**
 * The host API the app UI codes against (plan 01, 5.3). `EngageHost` in host.ts
 * implements it; UI tests use a fake.
 */
import type { ActivitySnapshot, EngageDoc, EngageLink, EngageSession, Reaction, StampAuth } from "@open-board/schema/engage";
import type { CardState } from "@open-board/schema/engage";

export interface EngageActivityView {
  id: string;
  kind: string;
  /** Kind label, or "Update needed" for unknown kinds. */
  label: string;
  title: string;
  state: CardState;
  hidden: boolean;
  respondents: number;
  /** Results on the card come from an earlier session (Start asks to clear). */
  oldSession: boolean;
  /** Kind known to this client. */
  known: boolean;
  presenterCanAnswer: boolean;
  /** Frame (slide) the card sits in, if any. */
  parentFrame: string | null;
  results: ActivitySnapshot | null;
  /** Why Start is disabled ("Mark a correct answer"), from the kind's `ready`; null when ready. */
  notReady?: string | null;
}

export interface EngageView {
  /** Board's live link (collab map), or null. */
  link: EngageLink | null;
  /** This tab runs the bridge for the link. */
  hosting: boolean;
  /** Some board peer (this tab included) hosts. False with a link = "The host is away." */
  hostPresent: boolean;
  /** Engage doc session (host tabs only). */
  session: EngageSession | null;
  /** Live participant count (host tabs only), else null. */
  participants: number | null;
  /** `${origin}${BASE}join/#${engageId}`, or null. */
  joinUrl: string | null;
  /** Activity cards on this board, in board order. */
  activities: EngageActivityView[];
  /** Engage doc above MAX_ENGAGE_DOC_BYTES. */
  overloaded: boolean;
  /** "Start activities when their slide is shown" (per browser). */
  autostart: boolean;
  /** Last one-time notice (respondent cap), or null. */
  notice: string | null;
}

export interface EngageHostApi {
  getView(): EngageView;
  subscribe(l: () => void): () => void;
  startSession(title?: string): Promise<void>;
  takeOver(): Promise<void>;
  endSession(): void;
  /** Starts a session first when none is live. Clears results from an earlier session. */
  start(shapeId: string): Promise<void>;
  stop(shapeId: string): void;
  setHidden(shapeId: string, hidden: boolean): void;
  /** Only when closed. */
  reset(shapeId: string): void;
  /** Kinds with `toPublic`: publish the full def. */
  reveal(shapeId: string): void;
  /** Kinds with `kindAction`. Throws when the op is refused (bad payload, unknown item); an op that waits for the session to sync toasts instead. */
  kindOp(shapeId: string, payload: unknown): void;
  /** The live engage doc while this tab hosts the session (Q&A panel reads it), else null. */
  liveDoc(): EngageDoc | null;
  /** This board's stamp key: reads of the live doc that should trust only host-signed entries (Q&A moderation). */
  liveAuth?(): StampAuth;
  exportStickies(shapeId: string): { frameId: string; count: number } | null;
  /** Kinds with `fullResults`: uncapped results from the live engage doc (host tabs), else null. */
  liveResults(shapeId: string): unknown | null;
  /** Called on any change to the live engage doc's activities or responses (host tabs). */
  subscribeLive(l: () => void): () => void;
  csv(shapeId: string): string | null;
  setReactions(on: boolean): void;
  setAutostart(on: boolean): void;
  onReaction(l: (r: Reaction) => void): () => void;
  destroy(): void;
}
