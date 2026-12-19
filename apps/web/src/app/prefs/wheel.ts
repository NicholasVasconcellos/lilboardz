import type { InputDevice } from "./prefs";

/** Minimal wheel event shape (easy to fake in tests). */
export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** A new wheel "stream" starts after this much quiet time. */
const STREAM_GAP_MS = 250;
/** Mouse notches are big (about 100px); trackpad steps are small. */
const MOUSE_MIN_DELTA = 50;

/**
 * Guess mouse vs trackpad from wheel events.
 * Trackpads send small or diagonal deltas; mice send line-mode or big vertical-only steps.
 * The guess only flips to "mouse" at the start of a stream, so trackpad momentum (which can
 * also send big vertical steps) doesn't flip it mid-scroll.
 */
export class WheelDetector {
  private last = -Infinity;
  constructor(public device: InputDevice = "mouse") {}

  feed(e: WheelLike, now: number): InputDevice {
    const fresh = now - this.last > STREAM_GAP_MS;
    this.last = now;
    if (e.deltaMode !== 0) return (this.device = "mouse");
    const ax = Math.abs(e.deltaX), ay = Math.abs(e.deltaY);
    if (ax > 0 || (ay > 0 && ay < MOUSE_MIN_DELTA && !Number.isInteger(e.deltaY))) return (this.device = "trackpad");
    if (ay > 0 && ay < MOUSE_MIN_DELTA / 2) return (this.device = "trackpad");
    if (fresh && ay >= MOUSE_MIN_DELTA && ax === 0 && !e.ctrlKey) return (this.device = "mouse");
    return this.device;
  }
}

export type WheelAction = { kind: "zoom"; deltaY: number } | { kind: "pan"; dx: number; dy: number };

/**
 * What a wheel event does. `k` converts deltaMode units to px.
 * Both: Ctrl/Cmd + wheel (and trackpad pinch, which browsers send as Ctrl + wheel) zooms.
 * Mouse: wheel zooms at the cursor; Shift + wheel pans sideways.
 * Trackpad: two-finger scroll pans; Shift makes vertical scroll pan sideways.
 */
export function wheelAction(e: WheelLike, device: InputDevice, k = 1): WheelAction {
  if (e.ctrlKey || e.metaKey) return { kind: "zoom", deltaY: e.deltaY * k };
  let dx = e.deltaX * k;
  let dy = e.deltaY * k;
  if (device === "mouse") {
    if (e.shiftKey) return { kind: "pan", dx: dx || dy, dy: 0 };
    return { kind: "zoom", deltaY: dy };
  }
  if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
  return { kind: "pan", dx, dy };
}
