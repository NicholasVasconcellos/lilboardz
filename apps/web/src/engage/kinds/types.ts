/**
 * UI registry types for activity kinds (plan 01, 7.1). Three registries:
 *   join.ts   participant components (join page and participant panel; no app imports)
 *   canvas.ts card drawers (board canvas and SVG export)
 *   editor.ts editor forms (app side panel)
 */
import type React from "react";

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
}

export interface KindJoinUI<D = any, R = any, S = any> {
  kind: string;
  Participant: React.FC<ParticipantProps<D, R>>;
  ParticipantResults?: React.FC<{ def: D; results: S; media?: EngageMediaSource; mine?: R | null }>;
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
}

export interface KindCanvasUI<D = any, S = any> {
  kind: string;
  /** Body area only. `results = null` draws the empty preview. */
  drawCard(ctx: CanvasRenderingContext2D, def: D, results: S | null, env: CardEnv): void;
  /** Escaped SVG markup for the body area. */
  cardSvg(def: D, results: S | null, env: CardEnv): string;
  /** One line, for the Engage panel list. */
  summary(def: D, results: S | null): string;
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

export interface KindEditorUI<D = any> {
  kind: string;
  icon: React.ReactNode;
  description: string;
  /** Fields below the common ones. */
  Editor: React.FC<{ def: D; onChange(def: D): void; ctx?: KindEditorCtx }>;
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
