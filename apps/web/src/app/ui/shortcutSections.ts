/** Extra generated sections for the shortcuts panel (e.g. text commands, plan 09). */
export interface ShortcutSection {
  id: string;
  title: string;
  rows(): Array<{ label: string; keys: string; when?: string }>;
}

const sections: ShortcutSection[] = [];

/** Adds a section after the registry groups. Returns a remove function. */
export function registerShortcutSection(s: ShortcutSection): () => void {
  sections.push(s);
  return () => {
    const i = sections.indexOf(s);
    if (i >= 0) sections.splice(i, 1);
  };
}

export function shortcutSections(): ShortcutSection[] {
  return [...sections];
}
