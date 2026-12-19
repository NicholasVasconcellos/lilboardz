/** Stop mouse clicks on chrome buttons from taking focus away from the board. */
export function keepCanvasFocus(e: { preventDefault(): void; target: EventTarget }) {
  const el = e.target as HTMLElement;
  if (el.closest?.("input, textarea, select")) return;
  e.preventDefault();
}
