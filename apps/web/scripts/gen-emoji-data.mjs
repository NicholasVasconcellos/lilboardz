// Builds src/app/emoji/emoji-data.json from emojibase-data (MIT).
// Run: npm run gen:emoji -w @open-board/web
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const data = JSON.parse(readFileSync(require.resolve("emojibase-data/en/data.json"), "utf8"));
const pkg = JSON.parse(readFileSync(require.resolve("emojibase-data/package.json"), "utf8"));

/** Newer emoji show as boxes on many devices; keep to what most fonts have. */
const MAX_VERSION = 15;
// Picker categories (emojibase group -> picker group). 2 = skin/hair components: skipped.
const GROUPS = [
  { key: "people", label: "People", from: [0, 1] },
  { key: "nature", label: "Nature", from: [3] },
  { key: "food", label: "Food & drink", from: [4] },
  { key: "activities", label: "Activities", from: [6] },
  { key: "travel", label: "Travel & places", from: [5] },
  { key: "objects", label: "Objects", from: [7] },
  { key: "symbols", label: "Symbols", from: [8] },
  { key: "flags", label: "Flags", from: [9] },
];
const groupOf = new Map(GROUPS.flatMap((g, i) => g.from.map((f) => [f, i])));

const rows = data
  .filter((e) => groupOf.has(e.group) && (e.version ?? 0) <= MAX_VERSION)
  .sort((a, b) => a.order - b.order)
  .map((e) => {
    const tags = [...new Set([e.label, ...(e.tags ?? [])].join(" ").toLowerCase().split(/[\s:,]+/).filter(Boolean))];
    const row = [e.emoji, e.label, tags.join(" "), groupOf.get(e.group)];
    // Skin tones: only the five single-tone variants.
    const skins = (e.skins ?? []).filter((s) => typeof s.tone === "number" && (s.version ?? 0) <= MAX_VERSION);
    if (skins.length === 5) row.push(skins.sort((a, b) => a.tone - b.tone).map((s) => s.emoji).join("|"));
    return row;
  });

const out = {
  about: `Generated from emojibase-data ${pkg.version} (MIT, https://emojibase.dev) by scripts/gen-emoji-data.mjs. Row: [emoji, name, keywords, group, skins?]`,
  groups: GROUPS.map(({ key, label }) => ({ key, label })),
  emojis: rows,
};
writeFileSync(new URL("../src/app/emoji/emoji-data.json", import.meta.url), JSON.stringify(out));
console.log(`${rows.length} emoji`);
