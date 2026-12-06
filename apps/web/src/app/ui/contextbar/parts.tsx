/**
 * Building blocks for the floating context toolbar. Sections (text, shape,
 * arrow, ...) compose these; keep them dumb and styling-only.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { COLOR_ORDER, swatch, type ColorName } from "../../engine/theme";
import { keepCanvasFocus } from "../canvasFocus";
import { isHexColor, type NamedColor } from "@open-board/schema";
import { ColorPicker, useRecentColors } from "./ColorPicker";

export const COLOR_LABEL: Record<NamedColor, string> = {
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
  label, onClick, pressed, disabled, children, wide, hasPopup, expanded, tour,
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
  /** Anchor for the guided tutorial (data-tour). */
  tour?: string;
}) {
  return (
    <button
      type="button"
      data-tour={tour}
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
    el.style.removeProperty("max-height");
    el.style.removeProperty("overflow-y");
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) {
      // Too tall for below: flip up if there's more room there, and cap height to the room left.
      const below = window.innerHeight - 8 - r.top;
      const above = (el.parentElement?.getBoundingClientRect().top ?? r.top) - 10 - 8;
      if (above > below) {
        el.style.top = "auto";
        el.style.bottom = "calc(100% + 10px)";
      }
      const room = Math.max(above, below);
      if (r.height > room) {
        el.style.maxHeight = `${Math.max(160, room)}px`;
        el.style.overflowY = "auto";
      }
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

/** Grid of palette colors. `none` adds a "no color" option first. Custom colors (recent + full picker) below. */
export function ColorGrid({
  value, onPick, kind = "solid", none, custom = true,
}: {
  value: ColorName | null | undefined;
  onPick: (c: ColorName | null) => void;
  kind?: SwatchKind;
  none?: string;
  /** Show recent custom colors and the full picker (default on). */
  custom?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [recent] = useRecentColors();
  const hexValue = value && isHexColor(value) ? value.toLowerCase() : null;
  const chips = [...new Set([...(hexValue ? [hexValue] : []), ...recent])].slice(0, 6);
  return (
    <>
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
            style={{ background: swatch(c)[kind] }}
            onMouseDown={keepCanvasFocus}
            onClick={() => onPick(c)}
          />
        ))}
      </div>
      {custom && (
        <>
          <div className="ob-cb-colors ob-cb-custom" role="group" aria-label="Custom colors">
            {chips.map((c) => (
              <button
                type="button"
                key={c}
                className="ob-swatch"
                aria-pressed={hexValue === c}
                aria-label={`Custom ${c.toUpperCase()}`}
                title={c.toUpperCase()}
                style={{ background: swatch(c)[kind] }}
                onMouseDown={keepCanvasFocus}
                onClick={() => onPick(c as ColorName)}
              />
            ))}
            <button
              type="button"
              className="ob-swatch ob-swatch-more"
              aria-label={open ? "Hide color picker" : "More colors"}
              title={open ? "Hide color picker" : "More colors"}
              aria-expanded={open}
              onMouseDown={keepCanvasFocus}
              onClick={() => setOpen(!open)}
            />
          </div>
          {open && (
            <ColorPicker
              value={hexValue ?? (value ? swatch(value).solid : "#2f5fd0")}
              onPick={(h) => onPick(h as ColorName)}
            />
          )}
        </>
      )}
    </>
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
  /** Typing "auto", or clearing the field, then Enter or leaving it calls this (back to automatic). */
  onAuto?: () => void;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const isAuto = value == null && auto != null;
  const shown = value != null ? String(Math.round(value)) : isAuto ? "Auto" : "";
  // While focused the field holds what the user typed, so it can be cleared and
  // retyped. Typed values apply on Enter or blur (one undo step); Escape cancels.
  const [draft, setDraft] = useState<string | null>(null);
  const cancel = useRef(false);
  const bump = (dir: 1 | -1) => {
    setDraft(null);
    const cur = value ?? auto ?? min;
    onChange(clamp(typeof step === "function" ? step(Math.round(cur), dir) : cur + dir * step));
  };
  const commit = (text: string) => {
    setDraft(null);
    if (text === shown) return; // focus then leave without typing changes nothing
    const t = text.trim();
    if (onAuto && (!t || /^a(u(to?)?)?$/i.test(t))) {
      if (!isAuto) onAuto();
      return;
    }
    const v = parseFloat(t.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(v) && clamp(v) !== value) onChange(clamp(v));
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
        onChange={(e) => setDraft(e.target.value)}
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
  label, onClick, icon, shortcut, pressed, danger, disabled,
}: {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  shortcut?: string;
  pressed?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ob-cb-item${danger ? " ob-cb-danger" : ""}`}
      role="menuitem"
      aria-pressed={pressed}
      disabled={disabled}
      aria-disabled={disabled}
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
