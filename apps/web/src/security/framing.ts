/**
 * True when this page runs inside a frame whose ancestor is our own origin.
 *
 * A `web` embed is refused when its URL is our origin, but the framed page can still
 * navigate or redirect there (www -> apex, github.io -> custom domain). Its sandbox has
 * `allow-scripts allow-same-origin`, so the nested app would run same-origin with the
 * board. The app refuses to start in that case. Cross-origin framing is not affected.
 */
export function framedBySameOrigin(win: Window = window): boolean {
  let w = win;
  // `parent` is readable cross-origin; `location.origin` throws unless same-origin.
  for (let i = 0; i < 32 && w.parent !== w; i++) {
    w = w.parent;
    try {
      if (w.location.origin === win.location.origin) return true;
    } catch {
      /* cross-origin ancestor */
    }
  }
  return false;
}
