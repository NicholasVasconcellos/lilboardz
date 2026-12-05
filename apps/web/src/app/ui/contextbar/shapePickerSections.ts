/** Sections for the context bar's "More shapes" picker: common kinds first, then every registered category. */
import { getShapeDef, listCategories } from "@open-board/shapes";

export type PickerItem = { id: string; label: string };
export type PickerSection = { id: string; label: string; items: PickerItem[] };

export const COMMON_SECTION = "common";

/** Case-insensitive; every word must hit the label, id, keywords or section label. */
function matches(item: PickerItem, sectionLabel: string, words: string[]): boolean {
  let keywords: string[] = [];
  try {
    keywords = getShapeDef(item.id).keywords ?? [];
  } catch {
    /* text / sticky kinds aren't registered shapes */
  }
  const hay = [item.label, item.id, sectionLabel, ...keywords].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * `common` is the short list shown when the picker is collapsed. Each shape appears once,
 * in the first section that has it. With a query, sections keep only matches; empty ones drop.
 */
export function shapePickerSections(common: PickerItem[], query = ""): PickerSection[] {
  const seen = new Set(common.map((c) => c.id));
  const sections: PickerSection[] = [{ id: COMMON_SECTION, label: "Common", items: common }];
  for (const c of listCategories()) {
    const items: PickerItem[] = [];
    for (const id of c.shapes) {
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({ id, label: getShapeDef(id).label });
    }
    if (items.length) sections.push({ id: c.id, label: c.label, items });
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return sections;
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => matches(i, s.label, words)) }))
    .filter((s) => s.items.length > 0);
}
