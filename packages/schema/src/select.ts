/** Pure selection queries shared by the web editor and the MCP server. */

type KindShape = { type: string; props?: unknown };

/** "geo:rectangle" for geo shapes, otherwise the record type. */
export function kindKey(s: KindShape): string {
  if (s.type === "geo") {
    const geo = (s.props as { geo?: unknown } | undefined)?.geo;
    if (typeof geo === "string") return `geo:${geo}`;
  }
  return s.type;
}

/** Ids of shapes with the same kind as any seed. Seeds included. */
export function sameKindIds(
  shapes: Iterable<{ id: string; type: string; props?: unknown }>,
  seedIds: Iterable<string>,
): string[] {
  const list = [...shapes];
  const seeds = new Set(seedIds);
  const kinds = new Set(list.filter((s) => seeds.has(s.id)).map(kindKey));
  return list.filter((s) => kinds.has(kindKey(s))).map((s) => s.id);
}

/** Ids in `all` that are not in `selected`, in `all` order. */
export function invertIds(all: Iterable<string>, selected: Iterable<string>): string[] {
  const sel = new Set(selected);
  return [...all].filter((id) => !sel.has(id));
}
