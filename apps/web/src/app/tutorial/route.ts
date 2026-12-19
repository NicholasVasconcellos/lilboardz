/**
 * Tutorial URL: `/app/?tour=<lessonId|menu>` (plan 11 §6.10). The `#<boardId>` hash is
 * kept as the board to return to. Only the `tour` param is read; `?item=` is left alone.
 */
import { useEffect, useState } from "react";
import { LESSON_ID_RE, TUTORIAL_MENU, TUTORIAL_PARAM } from "@open-board/schema";

/** Event fired after the tour param changes without a navigation (pushState). */
export const TOUR_EVENT = "ob:tour";

/** null = no tour; else "menu" or a lesson id. Unknown or unavailable ids become "menu". */
export function readTourParam(search: string, known: (id: string) => boolean): string | null {
  let raw: string | null;
  try {
    raw = new URLSearchParams(search).get(TUTORIAL_PARAM);
  } catch {
    return null;
  }
  if (raw === null) return null;
  if (raw === TUTORIAL_MENU) return TUTORIAL_MENU;
  return LESSON_ID_RE.test(raw) && known(raw) ? raw : TUTORIAL_MENU;
}

type Loc = { pathname: string; search?: string; hash: string };

/** Same page with `?tour=<id>`, other query params and the hash kept. */
export function tourUrl(id: string, loc: Loc = location): string {
  const p = new URLSearchParams(loc.search ?? "");
  p.set(TUTORIAL_PARAM, id);
  return `${loc.pathname}?${p.toString()}${loc.hash}`;
}

/** Same page without `tour`, hash kept. */
export function exitUrl(loc: Loc = location): string {
  const p = new URLSearchParams(loc.search ?? "");
  p.delete(TUTORIAL_PARAM);
  const q = p.toString();
  return `${loc.pathname}${q ? `?${q}` : ""}${loc.hash}`;
}

/** Open a lesson (or the picker) in this tab without a reload, or in a new tab. */
export function openTour(id: string, opts: { newTab?: boolean } = {}): void {
  const url = tourUrl(id);
  if (opts.newTab) {
    window.open(url, "_blank", "noopener");
    return;
  }
  // Already there (e.g. Lessons on the picker): no second history entry for Back to skip.
  if (url === `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, "", url);
  else history.pushState(null, "", url);
  window.dispatchEvent(new Event(TOUR_EVENT));
}

/** Leave the tutorial: back to the board in the hash (a new one when there is none). */
export function closeTour(): void {
  history.pushState(null, "", exitUrl());
  window.dispatchEvent(new Event(TOUR_EVENT));
}

/** Current tour id, following Back/Forward and openTour/closeTour. */
export function useTour(known: (id: string) => boolean): string | null {
  const [tour, setTour] = useState(() => readTourParam(location.search, known));
  useEffect(() => {
    const on = () => setTour(readTourParam(location.search, known));
    window.addEventListener("popstate", on);
    window.addEventListener(TOUR_EVENT, on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener(TOUR_EVENT, on);
    };
  }, [known]);
  return tour;
}
