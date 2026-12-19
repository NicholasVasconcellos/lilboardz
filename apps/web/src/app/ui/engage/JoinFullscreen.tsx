/** Full-screen join view (plan 01, 3.4): big QR, the full link, "N joined". A modal, not a shape. */
import { useEffect, useMemo, useRef } from "react";
import type { EngageHostApi } from "../../../engage/hostTypes";
import { qrPath } from "../../../engage/qr";
import { copyLink, joinedText, useEngage } from "./useEngage";
import { trapTab, useFocusReturn } from "./Confirm";

/** QR code as an SVG path: black on a white tile with a 4-module quiet zone, whatever the theme. */
export function QrCode({ text, className, label = "QR code to join" }: { text: string; className?: string; label?: string }) {
  const qr = useMemo(() => {
    try {
      return qrPath(text);
    } catch {
      return null;
    }
  }, [text]);
  if (!qr) return null;
  const n = qr.size + 8;
  return (
    <svg className={`ob-engage-qr${className ? ` ${className}` : ""}`} viewBox={`-4 -4 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-4} y={-4} width={n} height={n} fill="#fff" />
      <path d={qr.d} fill="#000" />
    </svg>
  );
}

export function JoinFullscreen({ host, toast, onClose }: { host: EngageHostApi; toast: (msg: string) => void; onClose: () => void }) {
  const view = useEngage(host);
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn();
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onClose]);
  const url = view.joinUrl;
  return (
    <div className="ob-engage-scrim ob-engage-full-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="ob-engage-full"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ob-engage-full-title"
        onKeyDown={(e) => trapTab(e, ref.current)}
      >
        <button className="ob-pill ob-engage-full-close" data-autofocus onClick={onClose}>Close</button>
        <h2 id="ob-engage-full-title">Join in</h2>
        {url ? (
          <>
            <QrCode text={url} className="ob-engage-qr-full" />
            <p className="ob-engage-full-link">{url}</p>
            <button className="ob-pill ob-pill-primary" onClick={() => copyLink(url, toast)}>Copy link</button>
            {view.participants !== null && <p className="ob-engage-full-count">{joinedText(view.participants)}</p>}
          </>
        ) : (
          <p>Start a session to show the join code.</p>
        )}
      </div>
    </div>
  );
}
