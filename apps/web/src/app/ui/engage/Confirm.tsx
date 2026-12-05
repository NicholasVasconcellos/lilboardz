/** Small confirm dialog for Engage actions: focus trap, Esc cancels, focus returns to the opener (3.8). */
import { useEffect, useRef, type KeyboardEvent } from "react";

export interface ConfirmRequest {
  message: string;
  confirm: string;
  danger?: boolean;
  onConfirm(): void;
}

/** Keep Tab inside `root`. */
export function trapTab(e: KeyboardEvent, root: HTMLElement | null) {
  if (e.key !== "Tab" || !root) return;
  const els = [...root.querySelectorAll<HTMLElement>("button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])")].filter(
    (el) => !(el as HTMLButtonElement).disabled,
  );
  if (!els.length) return;
  const first = els[0]!;
  const last = els[els.length - 1]!;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Remember the focused element on mount, restore it on unmount. */
export function useFocusReturn() {
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);
}

export function ConfirmDialog({ req, onClose }: { req: ConfirmRequest; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn();
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("[data-confirm]")?.focus();
  }, []);
  return (
    <div className="ob-engage-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="ob-island ob-engage-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-label={req.message}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
          trapTab(e, ref.current);
        }}
      >
        <p>{req.message}</p>
        <div className="ob-row">
          <button
            data-confirm
            className={`ob-pill ${req.danger ? "ob-engage-danger" : "ob-pill-primary"}`}
            onClick={() => {
              onClose();
              req.onConfirm();
            }}
          >
            {req.confirm}
          </button>
          <button className="ob-pill" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
