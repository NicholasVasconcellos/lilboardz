/**
 * Building blocks for the floating context toolbar. Sections (text, shape,
 * arrow, ...) compose these; keep them dumb and styling-only.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { COLOR_ORDER, PALETTE, type ColorName } from "../../engine/theme";
import { keepCanvasFocus } from "../Toolbar";

export const COLOR_LABEL: Record<ColorName, string> = {
  yellow: "Yellow", orange: "Orange", red: "Red", pink: "Pink", violet: "Violet", blue: "Blue",
  "light-blue": "Light blue", green: "Green", "light-green": "Light green", grey: "Grey", black: "Black", white: "White",
};

/** Which popover is open (one at a time per bar). */
interface PopoverState {
  open: string | null;
  setOpen: (id: string | null) => void;
}
export const PopoverContext = createContext<PopoverState>({ open: null, setOpen: () => {} });

export function usePopover(id: string) {
  const ctx = useContext(PopoverContext);
  const isOpen = ctx.open === id;
  return {
    isOpen,
    toggle: () => ctx.setOpen(isOpen ? null : id),
    close: () => ctx.setOpen(null),
    open: () => ctx.setOpen(id),
  };
}

export function BarGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ob-cb-group" role="group" aria-label={label}>
      {children}
    </div>
  );
}

export function BarButton({
  label, onClick, pressed, disabled, children, wide, hasPopup, expanded,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
  /** Show text next to the icon (min width grows). */
  wide?: boolean;
  hasPopup?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ob-cb-btn${wide ? " ob-cb-wide" : ""}`}
      title={label}
      aria-label={wide ? undefined : label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-haspopup={hasPopup ? "true" : undefined}
      aria-expanded={hasPopup ? !!expanded : undefined}
      disabled={disabled}
      onMouseDown={keepCanvasFocus}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A button that opens a panel under the toolbar. */
export function Popover({
  id, label, button, children, wide, width,
}: {
  id: string;
  label: string;
  button: ReactNode;
  children: ReactNode;
  wide?: boolean;
  width?: number;
}) {
  const p = usePopover(id);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!p.isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        p.close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [p.isOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the panel on screen: open upward near the bottom, shift left near the right edge.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!p.isOpen || !el) return;
    el.style.removeProperty("bottom");
    el.style.removeProperty("top");
    el.style.removeProperty("left");
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) {
      el.style.top = "auto";
      el.style.bottom = "calc(100% + 10px)";
    }
    if (r.right > window.innerWidth - 8) el.style.left = `${-4 - (r.right - window.innerWidth + 8)}px`;
  });
  return (
    <div className="ob-cb-pop-wrap">
      <BarButton label={label} onClick={p.toggle} hasPopup expanded={p.isOpen} wide={wide}>
        {button}
      </BarButton>
      {p.isOpen && (
        <div
          ref={panel}
          className="ob-cb-pop"
          role="dialog"
          aria-label={label}
          style={width ? { width } : undefined}
          onMouseDown={keepCanvasFocus}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export type SwatchKind = "solid" | "semi" | "note";

/** Grid of palette colors. `none` adds a "no color" option first. */
export function ColorGrid({
  value, onPick, kind = "solid", none,
}: {
  value: ColorName | null | undefined;
  onPick: (c: ColorName | null) => void;
  kind?: SwatchKind;
  none?: string;
}) {
  return (
    <div className="ob-cb-colors" role="group">
      {none && (
        <button
          type="button"
          className="ob-swatch ob-swatch-none"
          aria-pressed={value == null}
          aria-label={none}
          title={none}
          onMouseDown={keepCanvasFocus}
          onClick={() => onPick(null)}
        />
      )}
      {COLOR_ORDER.map((c) => (
        <button
          type="button"
          key={c}
          className="ob-swatch"
          aria-pressed={value === c}
          aria-label={COLOR_LABEL[c]}
          title={COLOR_LABEL[c]}
          style={{ background: PALETTE[c][kind] }}
          onMouseDown={keepCanvasFocus}
          onClick={() => onPick(c)}
        />
      ))}
    </div>
  );
}

/** Small round preview of a color, for toolbar buttons. Ring = border style. */
export function ColorDot({ color, ring }: { color: string | null; ring?: boolean }) {
  if (ring) {
    return <span className="ob-cb-dot ob-cb-ring" style={{ borderColor: color ?? "#c9c6bd" }} aria-hidden="true" />;
  }
  return <span className={`ob-cb-dot${color ? "" : " ob-swatch-none"}`} style={color ? { background: color } : undefined} aria-hidden="true" />;
}

/** Number field with − / + buttons. */
export function Stepper({
  label, value, min, max, step = 1, onChange, auto, onAuto,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  step?: number | ((v: number, dir: 1 | -1) => number);
  onChange: (v: number) => void;
  /** When set and `value` is null, the field shows "Auto" and steps start from this size. */
  auto?: number | null;
  /** Typing "auto" or clearing the field and leaving it calls this (back to automatic). */
  onAuto?: () => void;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const isAuto = value == null && auto != null;
  const shown = value != null ? String(Math.round(value)) : isAuto ? "Auto" : "";
  // While focused the field holds what the user typed, so it can be cleared and
  // retyped; values below `min` (e.g. "1" on the way to "12") wait for commit.
  const [draft, setDraft] = useState<string | null>(null);
  const cancel = useRef(false);
  const bump = (dir: 1 | -1) => {
    setDraft(null);
    const cur = value ?? auto ?? min;
    onChange(clamp(typeof step === "function" ? step(Math.round(cur), dir) : cur + dir * step));
  };
  const commit = (text: string) => {
    setDraft(null);
    const t = text.trim();
    if (onAuto && (/^a(uto?)?$/i.test(t) || (!t && isAuto))) return onAuto();
    const v = Number(t.replace(/[^0-9.]/g, ""));
    if (t && Number.isFinite(v) && v > 0 && clamp(v) !== value) onChange(clamp(v));
  };
  return (
    <div className="ob-cb-stepper" role="group" aria-label={label}>
      <input
        className={`ob-cb-num${isAuto && draft == null ? " is-auto" : ""}`}
        type="text"
        inputMode="numeric"
        aria-label={label}
        title={isAuto ? `${label}: auto (${Math.round(auto!)})` : label}
        value={draft ?? shown}
        placeholder="–"
        onFocus={(e) => {
          setDraft(shown);
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          const v = Number(text.replace(/[^0-9]/g, ""));
          if (/\d/.test(text) && Number.isFinite(v) && v >= min && v <= max) onChange(v);
        }}
        onBlur={(e) => {
          if (cancel.current) {
            cancel.current = false;
            setDraft(null);
          } else commit(e.target.value);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "ArrowUp") {
            e.preventDefault();
            bump(1);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            bump(-1);
          } else if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          else if (e.key === "Escape") {
            cancel.current = true;
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <div className="ob-cb-arrows">
        <button type="button" aria-label={`Increase ${label.toLowerCase()}`} onMouseDown={keepCanvasFocus} onClick={() => bump(1)}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 6.5l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
        <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} onMouseDown={keepCanvasFocus} onClick={() => bump(-1)}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
      </div>
    </div>
  );
}

/** Row in a popover menu. */
export function MenuItem({
  label, onClick, icon, shortcut, pressed, danger,
}: {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  shortcut?: string;
  pressed?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ob-cb-item${danger ? " ob-cb-danger" : ""}`}
      role="menuitem"
      aria-pressed={pressed}
      onMouseDown={keepCanvasFocus}
      onClick={onClick}
    >
      {icon && <span className="ob-cb-item-icon">{icon}</span>}
      <span className="ob-cb-item-label">{label}</span>
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  );
}

export function PopLabel({ children }: { children: ReactNode }) {
  return <div className="ob-pop-label">{children}</div>;
}
