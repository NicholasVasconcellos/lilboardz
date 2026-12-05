/**
 * Tutorial signals: one-line hooks for actions the store and camera can't show
 * (a panel opened, the fit button pressed). No-op when no lesson listens.
 */
export type TourSignal = "shortcuts-open" | "zoom-fit" | "command-bar-open";

const listeners = new Set<(name: TourSignal) => void>();

export function emitTourSignal(name: TourSignal): void {
  for (const l of [...listeners]) l(name);
}

export function onTourSignal(l: (name: TourSignal) => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
