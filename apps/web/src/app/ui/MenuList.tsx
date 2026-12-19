/**
 * Nested dropdown menu: actions, toggles, radios, links and submenus.
 * Keyboard: Up/Down move, Right/Enter opens a submenu, Left/Escape goes back.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./icons";

export type MenuItem =
  | { kind: "action"; label: string; icon?: string; kbd?: string; disabled?: boolean; onSelect(): void }
  | { kind: "toggle"; label: string; icon?: string; checked: boolean; disabled?: boolean; onChange(v: boolean): void }
  | { kind: "radio"; label: string; icon?: string; hint?: string; checked: boolean; onSelect(): void }
  | { kind: "sub"; label: string; icon?: string; items: MenuItem[] }
  | { kind: "link"; label: string; icon?: string; href: string; external?: boolean }
  | { kind: "sep" }
  | { kind: "note"; content: ReactNode };

interface Props {
  items: MenuItem[];
  /** Close the whole menu tree (after an action). */
  onClose(): void;
  /** Leave this submenu (Left / Escape). Root menus leave it out. */
  onBack?(): void;
  className?: string;
  label?: string;
  /** Focus the first item when shown. */
  autoFocus?: boolean;
}

const FOCUSABLE = ":scope > [data-mi], :scope > .ob-mi-wrap > [data-mi]";

export function MenuList({ items, onClose, onBack, className = "", label, autoFocus }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [openSub, setOpenSub] = useState<number | null>(null);
  const [focusSub, setFocusSub] = useState(false);
  const hoverTimer = useRef(0);

  useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, [autoFocus]);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const focusables = () => [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => !(el as HTMLButtonElement).disabled);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys inside an open submenu are handled there.
    if (e.target instanceof HTMLElement && e.target.closest("[role=menu]") !== ref.current) return;
    const list = focusables();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const move = (d: number) => {
      e.preventDefault();
      list[(i + d + list.length) % list.length]?.focus();
    };
    switch (e.key) {
      case "ArrowDown":
        return move(1);
      case "ArrowUp":
        return move(-1);
      case "Home":
        e.preventDefault();
        return list[0]?.focus();
      case "End":
        e.preventDefault();
        return list.at(-1)?.focus();
      case "ArrowRight": {
        const idx = Number((document.activeElement as HTMLElement | null)?.dataset.sub ?? NaN);
        if (!Number.isNaN(idx)) {
          e.preventDefault();
          setOpenSub(idx);
          setFocusSub(true);
        }
        return;
      }
      case "ArrowLeft":
        if (onBack) {
          e.preventDefault();
          e.stopPropagation();
          onBack();
        }
        return;
      case "Escape":
        e.stopPropagation();
        if (onBack) onBack();
        else onClose();
        return;
      case "Tab":
        onClose();
        return;
    }
  };

  const hover = (i: number | null) => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      setOpenSub(i);
      setFocusSub(false);
    }, i === null ? 250 : 80);
  };

  return (
    <div ref={ref} className={`ob-island ob-menu ${className}`} role="menu" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((it, i) => {
        switch (it.kind) {
          case "sep":
            return <hr key={i} />;
          case "note":
            return <div key={i} className="ob-menu-foot">{it.content}</div>;
          case "link":
            return (
              <a
                key={i} data-mi role="menuitem" href={it.href} onPointerEnter={() => hover(null)}
                {...(it.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                onClick={() => onClose()}
              >
                <Row icon={it.icon} label={it.label} />
              </a>
            );
          case "action":
            return (
              <button
                key={i} data-mi role="menuitem" disabled={it.disabled} onPointerEnter={() => hover(null)}
                onClick={() => {
                  onClose();
                  it.onSelect();
                }}
              >
                <Row icon={it.icon} label={it.label} />
                {it.kbd && <kbd>{it.kbd}</kbd>}
              </button>
            );
          case "toggle":
            return (
              <button
                key={i} data-mi role="menuitemcheckbox" aria-checked={it.checked} disabled={it.disabled}
                onPointerEnter={() => hover(null)} onClick={() => it.onChange(!it.checked)}
              >
                <Row icon={it.icon} label={it.label} />
                <span className="ob-switch" aria-hidden="true" />
              </button>
            );
          case "radio":
            return (
              <button key={i} data-mi role="menuitemradio" aria-checked={it.checked} onPointerEnter={() => hover(null)} onClick={() => it.onSelect()}>
                <Row icon={it.icon} label={it.label} hint={it.hint} />
                <span className="ob-radio" aria-hidden="true" />
              </button>
            );
          case "sub": {
            const open = openSub === i;
            return (
              <div key={i} className="ob-mi-wrap" onPointerEnter={() => hover(i)} onPointerLeave={() => open && hover(null)}>
                <button
                  data-mi data-sub={i} role="menuitem" aria-haspopup="menu" aria-expanded={open}
                  className={open ? "ob-mi-open" : ""}
                  onClick={() => {
                    clearTimeout(hoverTimer.current);
                    setOpenSub(open ? null : i);
                    setFocusSub(!open);
                  }}
                >
                  <Row icon={it.icon} label={it.label} />
                  <Icon name="chevron" size={18} />
                </button>
                {open && (
                  <MenuList
                    items={it.items}
                    label={it.label}
                    className="ob-submenu"
                    autoFocus={focusSub}
                    onClose={onClose}
                    onBack={() => {
                      setOpenSub(null);
                      ref.current?.querySelector<HTMLElement>(`[data-sub="${i}"]`)?.focus();
                    }}
                  />
                )}
              </div>
            );
          }
        }
      })}
    </div>
  );
}

function Row({ icon, label, hint }: { icon?: string; label: string; hint?: string }) {
  return (
    <span className="ob-mi-label">
      {icon ? <Icon name={icon} size={20} /> : <span className="ob-mi-noicon" />}
      <span>
        {label}
        {hint && <span className="ob-mi-hint">{hint}</span>}
      </span>
    </span>
  );
}

/** Close a popover on outside pointer down or Escape. */
export function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", esc);
    };
  }, [open, ref, close]);
}
