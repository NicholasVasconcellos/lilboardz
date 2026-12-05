import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { APP_NAME, REPO_URL } from "../../config";

/** Set once the intro was closed, so it shows on a device's first visit only. */
export const INTRO_KEY = "ob:intro-seen";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** True until the intro has been closed on this device. Blocked storage: don't show it. */
export function shouldShowIntro(storage: Storage | null = defaultStorage()): boolean {
  try {
    return !!storage && storage.getItem(INTRO_KEY) === null;
  } catch {
    return false;
  }
}

export function markIntroSeen(storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(INTRO_KEY, "1");
  } catch {
    /* storage blocked */
  }
}

/** First-visit intro. Shows once per device; any close marks it seen. `onTour` adds a "Take the tutorial" button. */
export function IntroDialog({ storage, onTour }: { storage?: Storage | null; onTour?: () => void }) {
  const store = useMemo(() => (storage === undefined ? defaultStorage() : storage), [storage]);
  const [open, setOpen] = useState(() => shouldShowIntro(store));
  const startRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    markIntroSeen(store);
    setOpen(false);
  }, [store]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    startRef.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("keydown", esc, true);
      prev?.focus?.();
    };
  }, [open, close]);

  if (!open) return null;
  return (
    <div className="ob-scrim ob-intro-scrim" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="ob-island ob-dialog ob-intro" role="dialog" aria-modal="true" aria-labelledby="ob-intro-title" aria-describedby="ob-intro-body">
        <h2 id="ob-intro-title">Hi, welcome to {APP_NAME}</h2>
        <div id="ob-intro-body">
          <p>This is a small whiteboard I build in my spare time. It's free to use. No account, no ads, no paid plans.</p>
          <p>Boards save in your browser. Share the link and others can join you live. The code is open on <a href={REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>.</p>
        </div>
        <div className="ob-intro-actions">
          {onTour && (
            <button className="ob-pill" onClick={() => {
              close();
              onTour();
            }}>Take the tutorial</button>
          )}
          <button ref={startRef} className="ob-pill ob-pill-primary" onClick={close}>Start drawing</button>
        </div>
      </div>
    </div>
  );
}
