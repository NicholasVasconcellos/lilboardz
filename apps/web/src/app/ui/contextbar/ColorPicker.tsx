/**
 * Full color picker: color wheel (hue around, saturation outward), brightness
 * slider, hex field, eyedropper and recent custom colors. Lives inside the
 * context toolbar's color popovers, under the palette swatches.
 */
import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { hexToHsv, hsToWheel, hsvToHex, loadRecent, normalizeHex, pushRecent, saveRecent, wheelToHs, type Hsv } from "./color";
import { pickScreenColor } from "./eyedropper";

/** Live edits (dragging the wheel) fold into one undo step. Provided by the context bar. */
export const LiveEditContext = createContext<{ begin(): void; end(): void }>({ begin() {}, end() {} });

// Recent colors are shared by every picker on the page.
let recent: string[] | null = null;
const recentListeners = new Set<() => void>();
export function useRecentColors(): [string[], (hex: string) => void] {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    recentListeners.add(l);
    return () => void recentListeners.delete(l);
  }, []);
  recent ??= loadRecent();
  const add = (hex: string) => {
    recent = pushRecent(recent ?? [], hex);
    saveRecent(recent);
    recentListeners.forEach((l) => l());
  };
  return [recent, add];
}

const WHEEL = 152;
const R = WHEEL / 2;

export function ColorPicker({ value, onPick }: { value: string; onPick: (hex: string) => void }) {
  const live = useContext(LiveEditContext);
  const [, addRecent] = useRecentColors();
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const hex = hsvToHex(hsv);
  const [draft, setDraft] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const wheel = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const frame = useRef(0);
  const pending = useRef<string | null>(null);

  // Follow outside changes (another swatch, undo), but not our own echo.
  useEffect(() => {
    if (!dragging.current && normalizeHex(value) !== hex) setHsv(hexToHsv(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** Write at most once per frame while dragging. */
  const emit = (h: string) => {
    pending.current = h;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (pending.current) onPick(pending.current);
    });
  };
  const flush = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (pending.current) onPick(pending.current);
    pending.current = null;
  };

  const fromPointer = (e: PointerEvent) => {
    const r = wheel.current!.getBoundingClientRect();
    const { h, s } = wheelToHs(e.clientX - r.left - R, e.clientY - r.top - R, R);
    const next = { ...hsv, h, s, v: hsv.v < 0.05 ? 1 : hsv.v };
    setHsv(next);
    emit(hsvToHex(next));
  };
  const start = () => {
    dragging.current = true;
    live.begin();
  };
  const end = () => {
    if (!dragging.current) return;
    dragging.current = false;
    flush();
    live.end();
    addRecent(hsvToHex(hsv));
  };
  const commit = (next: Hsv) => {
    setHsv(next);
    const h = hsvToHex(next);
    onPick(h);
    addRecent(h);
  };

  const onWheelKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    let next: Hsv | null = null;
    if (e.key === "ArrowLeft") next = { ...hsv, h: (hsv.h - step + 360) % 360 };
    else if (e.key === "ArrowRight") next = { ...hsv, h: (hsv.h + step) % 360 };
    else if (e.key === "ArrowUp") next = { ...hsv, s: Math.min(1, hsv.s + step / 100) };
    else if (e.key === "ArrowDown") next = { ...hsv, s: Math.max(0, hsv.s - step / 100) };
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    commit(next);
  };

  const thumb = hsToWheel(hsv.h, hsv.s, R);
  const pure = hsvToHex({ h: hsv.h, s: hsv.s, v: 1 });

  return (
    <div className="ob-cpick">
      <div
        ref={wheel}
        className="ob-cpick-wheel"
        style={{ width: WHEEL, height: WHEEL }}
        role="slider"
        tabIndex={0}
        aria-label="Hue and saturation (arrows: left/right hue, up/down saturation)"
        aria-valuetext={`Hue ${Math.round(hsv.h)}°, saturation ${Math.round(hsv.s * 100)}%`}
        aria-valuenow={Math.round(hsv.h)}
        aria-valuemin={0}
        aria-valuemax={359}
        onKeyDown={onWheelKey}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          start();
          fromPointer(e);
        }}
        onPointerMove={(e) => dragging.current && fromPointer(e)}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <div className="ob-cpick-shade" style={{ opacity: 1 - hsv.v }} />
        <div className="ob-cpick-thumb" style={{ left: R + thumb.x, top: R + thumb.y, background: hex }} />
      </div>
      <input
        className="ob-cpick-bright"
        type="range"
        min={0}
        max={100}
        value={Math.round(hsv.v * 100)}
        aria-label="Brightness"
        style={{ background: `linear-gradient(to right, #000, ${pure})` }}
        onPointerDown={start}
        onPointerUp={end}
        onKeyDown={(e) => e.stopPropagation()}
        onKeyUp={() => {
          if (!dragging.current) addRecent(hex);
        }}
        onChange={(e) => {
          const next = { ...hsv, v: Number(e.target.value) / 100 };
          setHsv(next);
          if (dragging.current) emit(hsvToHex(next));
          else onPick(hsvToHex(next));
        }}
      />
      <div className="ob-cpick-row">
        <span className="ob-cpick-preview" style={{ background: hex }} aria-hidden="true" />
        <input
          className="ob-cpick-hex"
          type="text"
          aria-label="Hex color"
          spellCheck={false}
          maxLength={22}
          value={draft ?? hex.toUpperCase()}
          onFocus={(e) => {
            setDraft(hex.toUpperCase());
            e.currentTarget.select();
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const h = draft != null ? normalizeHex(draft) : null;
            setDraft(null);
            if (h && h !== hex) commit(hexToHsv(h));
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape") {
              setDraft(null);
              setTimeout(() => (e.target as HTMLInputElement).blur());
            }
          }}
        />
        <button
          type="button"
          className="ob-cpick-drop"
          aria-label="Pick a color from the screen"
          title="Pick a color from the screen"
          aria-pressed={picking}
          onClick={async () => {
            setPicking(true);
            const h = await pickScreenColor();
            setPicking(false);
            if (h) commit(hexToHsv(h));
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.5 5.5l4 4" />
            <path d="M16.5 3.5a2.1 2.1 0 013 3l-2 2-3-3 2-2z" />
            <path d="M14.5 7.5L6 16v2h2l8.5-8.5" />
            <path d="M4 20l2-2" />
          </svg>
        </button>
      </div>
    </div>
  );
}
