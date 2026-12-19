/** Applies a theme's `ui` tokens to the app chrome as CSS custom properties. */
import type { BoardTheme } from "@open-board/schema";
import { luminance } from "../engine/effects";
import { onThemeChange, ACTIVE_THEME } from "../engine/theme";
import "./themes";

const readable = (bg: string) => (luminance(bg) > 0.4 ? "#1d1f23" : "#ffffff");

export function applyChrome(t: BoardTheme, root: HTMLElement = document.documentElement) {
  const u = t.ui;
  const vars: Record<string, string> = {
    "--ob-bg": u.bg,
    "--ob-panel": u.panel,
    "--ob-line": u.line,
    "--ob-ink": u.ink,
    "--ob-muted": u.muted,
    "--ob-accent": u.accent,
    "--ob-accent-soft": u.accentSoft,
    "--ob-error": u.error,
    "--ob-warn": u.warn,
    "--ob-radius": `${u.radius}px`,
    "--ob-shadow": u.shadow,
    "--ob-blur": `${u.blur}px`,
    "--ob-font": t.fonts[u.font],
    "--ob-on-ink": readable(u.ink),
    "--ob-on-accent": readable(u.accent),
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  // Themes may ship extra chrome CSS scoped to [data-theme="<id>"] (ui/themes/<id>.css).
  root.dataset.theme = t.id;
  root.style.colorScheme = t.mode;
}

let installed = false;
/** Keep the chrome in step with the active board theme. */
export function installChrome() {
  if (installed) return;
  installed = true;
  applyChrome(ACTIVE_THEME);
  onThemeChange((t) => applyChrome(t));
}
