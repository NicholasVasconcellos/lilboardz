import { useEffect, useRef, useState } from "react";
import { THEMES, type BoardTheme } from "@open-board/schema";
import { getShapeDef, hasShape } from "@open-board/shapes";
import type { Editor } from "../engine/editor";
import { backgroundCss } from "../engine/effects";
import { useUi } from "./useEditor";
import { getDefaultThemeId, setDefaultThemeId } from "./themePrefs";

/** Small preview: the theme's canvas with a sticky, a shape and a line. */
function ThemePreview({ t }: { t: BoardTheme }) {
  const p = t.palette;
  const r = (n: number | undefined) => `${Math.min(6, (n ?? 0) / 3)}px`;
  return (
    <span className="ob-theme-preview" style={{ background: backgroundCss(t.canvas.background) }} aria-hidden="true">
      <span style={{ background: p[t.defaults.sticky.color].note, borderRadius: r(t.sticky.radius), left: 8, top: 10 }} />
      <span style={{ background: p.blue.semi, border: `2px solid ${p.blue.solid}`, borderRadius: r(t.geo.radius), left: 40, top: 16 }} />
      <span style={{ background: p.pink.note, borderRadius: r(t.sticky.radius), left: 72, top: 8 }} />
    </span>
  );
}

export function ThemePicker({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  const [open, setOpen] = useState(false);
  const [colors, setColors] = useState(false);
  const [sizes, setSizes] = useState(false);
  const [def, setDef] = useState(getDefaultThemeId);
  const [note, setNote] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const current = THEMES.find((t) => t.id === ui.themeId) ?? THEMES[0]!;
  return (
    <div className="ob-menu-wrap" ref={ref}>
      <button className="ob-btn" data-tour="theme-picker" aria-haspopup="dialog" aria-expanded={open} aria-label="Board theme" title="Board theme" onClick={() => setOpen(!open)}>
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3.5a8.5 8.5 0 100 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7h2.2c2 0 3.7-1.6 3.7-3.7C20.5 6.6 16.7 3.5 12 3.5z" />
          <circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7.5" r="1" /><circle cx="14.5" cy="7.5" r="1" />
        </svg>
      </button>
      {open && (
        <div className="ob-island ob-theme-panel" role="dialog" aria-label="Board theme">
          <div className="ob-theme-title">Board theme</div>
          <div className="ob-theme-list" role="radiogroup" aria-label="Themes">
            {THEMES.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={t.id === current.id}
                className="ob-theme-card"
                onClick={() => {
                  setNote(null);
                  editor.applyTheme(t.id);
                }}
              >
                <ThemePreview t={t} />
                <span className="ob-theme-name">
                  {t.name}
                  {t.id === def && <span className="ob-theme-badge">Default</span>}
                </span>
                <span className="ob-theme-desc">{t.description}</span>
                {t.defaults.node && <span className="ob-theme-desc ob-theme-node">Starts with: {startsWith(t)}</span>}
              </button>
            ))}
          </div>
          <label className="ob-theme-check">
            <input type="checkbox" checked={colors} onChange={(e) => setColors(e.target.checked)} />
            Also reset object colors
          </label>
          <label className="ob-theme-check">
            <input type="checkbox" checked={sizes} onChange={(e) => setSizes(e.target.checked)} />
            Also reset font sizes to auto-fit
          </label>
          <div className="ob-theme-actions">
            <button
              className="ob-pill"
              onClick={() => {
                const n = editor.applyTheme(current.id, { toAll: true, colors, sizes });
                setNote(n ? `Restyled ${n} object${n === 1 ? "" : "s"}.` : "Everything already matches.");
              }}
            >
              Apply to all objects
            </button>
            <button
              className="ob-pill"
              disabled={def === current.id}
              onClick={() => {
                setDefaultThemeId(current.id);
                setDef(current.id);
                setNote(`New boards will use ${current.name}.`);
              }}
            >
              Set as my default
            </button>
          </div>
          <div className="ob-theme-note" role="status">{note}</div>
        </div>
      )}
    </div>
  );
}

/** The theme's default node, in words ("Sticky note", "Rounded rectangle"). */
export function startsWith(t: BoardTheme): string {
  if (t.defaults.node === "sticky") return "Sticky note";
  const kind = t.defaults.geo.geo ?? "rectangle";
  return getShapeDef(hasShape(kind) ? kind : "rectangle").label;
}
