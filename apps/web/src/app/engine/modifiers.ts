/** Pointer modifier rules shared by the editor and the context menu. Pure. */
type ModKeys = { ctrlKey: boolean; metaKey: boolean; button?: number };

/** Platform key that adds to / removes from the selection: Cmd on Mac, Ctrl elsewhere. */
export function toggleMod(e: ModKeys, mac: boolean): boolean {
  return mac ? e.metaKey : e.ctrlKey;
}

/** macOS Ctrl+click is the system secondary click. */
export function isMacSecondaryClick(e: ModKeys, mac: boolean): boolean {
  return mac && e.ctrlKey && !e.metaKey && (e.button ?? 0) === 0;
}
