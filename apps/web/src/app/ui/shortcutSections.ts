/** Extra generated sections for the shortcuts panel (e.g. text commands, plan 09). */
export interface ShortcutSection {
  id: string;
  title: string;
  rows(): Array<{ label: string; keys: string; when?: string }>;
}

const sections: ShortcutSection[] = [];
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  for (const l of [...listeners]) l();
};

/** Adds a section after the registry groups. Returns a remove function. */
export function registerShortcutSection(s: ShortcutSection): () => void {
  sections.push(s);
  changed();
  return () => {
    const i = sections.indexOf(s);
    if (i >= 0) {
      sections.splice(i, 1);
      changed();
    }
  };
}

/** For useSyncExternalStore: an open panel re-renders when sections come or go. */
export function subscribeShortcutSections(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
export const shortcutSectionsVersion = () => version;

export function shortcutSections(): ShortcutSection[] {
  return [...sections];
}
