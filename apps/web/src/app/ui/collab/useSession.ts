import { useEffect, useRef, useSyncExternalStore } from "react";
import type { BoardSession, SessionView } from "../../../sync/session";

export function useSession(s: BoardSession): SessionView {
  return useSyncExternalStore(s.subscribe, s.getView);
}

/** Closes a popover on outside pointerdown or Escape. */
export function useDismiss<T extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", esc);
    };
  }, [open, close]);
  return ref;
}

export function fmtClock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Short two-note chime (Web Audio; no files, no network). */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.4);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.45);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* audio blocked */
  }
}

/** Time left as a clock, or "2d 3h" past a day. */
export function fmtLeft(ms: number): string {
  if (ms < 86_400_000) return fmtClock(ms);
  const h = Math.ceil(ms / 3_600_000);
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Move focus to a session chip's expand button (after a panel is minimized into it). */
export function focusChipExpand(kind: "timer" | "vote" | "poll") {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-chip-expand="${kind}"]`)?.focus());
}
