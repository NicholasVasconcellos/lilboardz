/**
 * STUB (replaced by the engine/host workstream): EngageHost, one per board tab (plan 01, 5.3).
 */
import type { Editor } from "../app/engine/editor";
import type { BoardSession } from "../sync/session";
import type { LiveSync } from "../sync/live";
import type { EngageHostApi } from "./hostTypes";

export interface EngageHostOptions {
  connect?: boolean;
  signalingEnv?: string;
}

export declare class EngageHost implements EngageHostApi {
  constructor(editor: Editor, session: BoardSession, live: LiveSync | null, opts?: EngageHostOptions);
  getView: EngageHostApi["getView"];
  subscribe: EngageHostApi["subscribe"];
  startSession: EngageHostApi["startSession"];
  takeOver: EngageHostApi["takeOver"];
  endSession: EngageHostApi["endSession"];
  start: EngageHostApi["start"];
  stop: EngageHostApi["stop"];
  setHidden: EngageHostApi["setHidden"];
  reset: EngageHostApi["reset"];
  reveal: EngageHostApi["reveal"];
  kindOp: EngageHostApi["kindOp"];
  exportStickies: EngageHostApi["exportStickies"];
  csv: EngageHostApi["csv"];
  setReactions: EngageHostApi["setReactions"];
  setAutostart: EngageHostApi["setAutostart"];
  onReaction: EngageHostApi["onReaction"];
  destroy: EngageHostApi["destroy"];
}
