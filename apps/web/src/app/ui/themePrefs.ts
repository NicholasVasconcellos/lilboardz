/** "Set as my default" theme: saved on this device, used for new boards. */
import { DEFAULT_THEME_ID, isThemeId } from "@open-board/schema";

const KEY = "ob.defaultTheme";

export function getDefaultThemeId(): string {
  try {
    const v = localStorage.getItem(KEY);
    return isThemeId(v) ? v : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function setDefaultThemeId(id: string) {
  if (!isThemeId(id)) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Storage blocked (private mode): the default just isn't remembered.
  }
}

/** Boards created in this tab; they start with the user's default theme. */
const fresh = new Set<string>();
export const markFreshBoard = (id: string) => fresh.add(id);
export const takeFreshBoard = (id: string) => fresh.delete(id);
