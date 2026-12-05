/** React glue for the Engage host (plan 01, 3.1 to 3.6): view hook, local UI state, copy helpers. */
import { useSyncExternalStore } from "react";
import type { EngageActivityView, EngageHostApi, EngageView } from "../../../engage/hostTypes";

export function useEngage(host: EngageHostApi): EngageView {
  return useSyncExternalStore(host.subscribe, host.getView);
}

/** Local (this tab) Engage UI: which card is being edited, full-screen join view, participant panel. */
export interface EngageUiState {
  /** Activity shape id open in the editor panel. */
  editing: string | null;
  /** Full-screen join view open. */
  join: boolean;
  /** "Answer here" participant panel open. */
  answering: boolean;
  /** Activity shape id open in its kind's manage panel (Q&A "Questions"). */
  managing: string | null;
}

export class EngageUi {
  private state: EngageUiState = { editing: null, join: false, answering: false, managing: null };
  private listeners = new Set<() => void>();
  get = (): EngageUiState => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  set(patch: Partial<EngageUiState>) {
    const next = { ...this.state, ...patch };
    if (next.editing === this.state.editing && next.join === this.state.join && next.answering === this.state.answering && next.managing === this.state.managing) return;
    this.state = next;
    for (const l of this.listeners) l();
  }
}

export function useEngageUi(ui: EngageUi): EngageUiState {
  return useSyncExternalStore(ui.subscribe, ui.get);
}

/** What the app passes down: the host and this tab's Engage UI state. */
export interface EngageCtx {
  host: EngageHostApi;
  ui: EngageUi;
}

/** "No answers yet", "1 answer", "12 answers". */
export function answersText(n: number): string {
  return n === 0 ? "No answers yet" : n === 1 ? "1 answer" : `${n} answers`;
}

/** State pill text (3.2). */
export function pillText(a: EngageActivityView): string {
  if (!a.known) return "Update needed";
  return a.state === "draft" ? "Draft" : a.state === "open" ? "Live" : "Closed";
}

/** "N joined". */
export function joinedText(n: number): string {
  return `${n} joined`;
}

/** Copy the join link; toasts the result. */
export function copyLink(url: string, toast: (msg: string) => void): void {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (!clip?.writeText) return toast("Couldn't copy the link.");
  clip.writeText(url).then(
    () => toast("Link copied"),
    () => toast("Couldn't copy the link."),
  );
}

/** The link as shown on cards: no scheme. */
export function linkWithoutScheme(url: string): string {
  return url.replace(/^[a-z]+:\/\//i, "");
}
