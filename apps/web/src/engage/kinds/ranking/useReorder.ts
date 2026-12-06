/**
 * Drag to reorder for the ranking form (plan 06, 3.3). No drag-and-drop library:
 * - handle: pointer events (mouse, pen, touch), drag starts at once with pointer capture;
 * - rest of the row, touch only: long-press (300 ms, under 8 px of movement) starts the drag;
 *   a non-passive touchmove listener stops page scrolling only while a drag is active.
 * While dragging, rows render in `preview` order. Drop commits; cancel, Escape or a hidden
 * page restores the order from before the drag.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { indexFromY, move } from "./reorder";

export const LONG_PRESS_MS = 300;
export const LONG_PRESS_SLOP = 8;
const EDGE = 48;

interface Drag {
  id: string;
  from: number;
  start: string[];
  startY: number;
  center0: number;
  mids: number[];
  to: number;
}

export interface ReorderOptions {
  order: readonly string[];
  /** Called on drop when the order changed. */
  commit(next: string[], id: string, to: number): void;
  enabled: boolean;
  listRef: RefObject<HTMLElement | null>;
}

export function useReorder({ order, commit, enabled, listRef }: ReorderOptions) {
  const [preview, setPreview] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const live = useRef({ order, commit, enabled });
  live.current = { order, commit, enabled };

  const begin = useCallback(
    (id: string, clientY: number): boolean => {
      const list = listRef.current;
      const cur = [...live.current.order];
      const from = cur.indexOf(id);
      if (!list || from < 0 || !live.current.enabled) return false;
      const rects = new Map<string, DOMRect>();
      for (const el of list.querySelectorAll<HTMLElement>("[data-rank-id]")) rects.set(el.dataset.rankId!, el.getBoundingClientRect());
      const mid = (r: DOMRect | undefined) => (r ? r.top + r.height / 2 : 0);
      drag.current = {
        id,
        from,
        start: cur,
        startY: clientY,
        center0: mid(rects.get(id)),
        mids: cur.filter((x) => x !== id).map((x) => mid(rects.get(x))),
        to: from,
      };
      setDragging(id);
      setPreview(cur);
      return true;
    },
    [listRef],
  );

  const moveTo = useCallback((clientY: number) => {
    const d = drag.current;
    if (!d) return;
    const to = indexFromY(d.center0 + (clientY - d.startY), d.mids);
    if (to !== d.to) {
      d.to = to;
      setPreview(move(d.start, d.from, to));
    }
    if (typeof window !== "undefined" && window.innerHeight) {
      if (clientY < EDGE) window.scrollBy?.(0, -8);
      else if (clientY > window.innerHeight - EDGE) window.scrollBy?.(0, 8);
    }
  }, []);

  const end = useCallback((keep: boolean) => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    setPreview(null);
    if (keep && d && d.to !== d.from) live.current.commit(move(d.start, d.from, d.to), d.id, d.to);
  }, []);

  // Pointer drag from the handle.
  const handleProps = useCallback(
    (id: string) => ({
      onPointerDown(e: ReactPointerEvent<HTMLElement>) {
        if (e.button !== 0 || !begin(id, e.clientY)) return;
        e.preventDefault();
        const el = e.currentTarget;
        const pid = e.pointerId;
        try {
          el.setPointerCapture?.(pid);
        } catch {
          /* not supported */
        }
        const onMove = (ev: PointerEvent) => moveTo(ev.clientY);
        const done = (keep: boolean) => () => {
          el.removeEventListener("pointermove", onMove);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", cancel);
          end(keep);
        };
        const up = done(true);
        const cancel = done(false);
        el.addEventListener("pointermove", onMove);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", cancel);
      },
    }),
    [begin, moveTo, end],
  );

  // Long-press on touch, Escape, page hidden.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: { id: string; x: number; y: number } | null = null;
    let lastY = 0;
    const clear = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
    };
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      const target = e.target as Element | null;
      if (!t || e.touches.length > 1 || !target || target.closest("button")) return;
      const row = target.closest<HTMLElement>("[data-rank-id]");
      if (!row || !live.current.enabled) return;
      pending = { id: row.dataset.rankId!, x: t.clientX, y: t.clientY };
      lastY = t.clientY;
      timer = setTimeout(() => {
        const p = pending;
        clear();
        if (p && begin(p.id, lastY)) navigator.vibrate?.(10);
      }, LONG_PRESS_MS);
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      lastY = t.clientY;
      if (pending && Math.hypot(t.clientX - pending.x, t.clientY - pending.y) > LONG_PRESS_SLOP) clear();
      if (drag.current) {
        e.preventDefault();
        moveTo(t.clientY);
      }
    };
    const onEnd = () => {
      clear();
      if (drag.current) end(true);
    };
    const onCancel = () => {
      clear();
      if (drag.current) end(false);
    };
    const onMenu = (e: Event) => {
      if (pending || drag.current) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current) end(false);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") onCancel();
    };
    list.addEventListener("touchstart", onStart, { passive: true });
    list.addEventListener("touchmove", onMove, { passive: false });
    list.addEventListener("touchend", onEnd);
    list.addEventListener("touchcancel", onCancel);
    list.addEventListener("contextmenu", onMenu);
    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clear();
      list.removeEventListener("touchstart", onStart);
      list.removeEventListener("touchmove", onMove);
      list.removeEventListener("touchend", onEnd);
      list.removeEventListener("touchcancel", onCancel);
      list.removeEventListener("contextmenu", onMenu);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [listRef, begin, moveTo, end]);

  // A def change or disabling mid-drag cancels it.
  useEffect(() => {
    if (!enabled && drag.current) end(false);
  }, [enabled, end]);

  return { preview, dragging, handleProps, cancel: () => drag.current && end(false) };
}
