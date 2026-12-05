/**
 * Emoji catalog for the picker: lazy-loaded data, search, skin tones, recents,
 * and the built-in sticker set. Pure logic; no React.
 */
export type EmojiRow = [emoji: string, name: string, keywords: string, group: number, skins?: string];
export interface EmojiGroup { key: string; label: string }
export interface Catalog { groups: EmojiGroup[]; emojis: EmojiRow[] }

let loading: Promise<Catalog> | null = null;
/** Loaded on first open, as its own chunk (~45 KB gzipped). */
export function loadCatalog(): Promise<Catalog> {
  loading ??= import("./emoji-data.json").then((m) => {
    const d = (m as unknown as { default: Catalog }).default;
    return { groups: d.groups, emojis: d.emojis };
  });
  return loading;
}

/** 0 = default yellow, 1..5 = light..dark. */
export type SkinTone = 0 | 1 | 2 | 3 | 4 | 5;
export const SKIN_SWATCHES = ["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"] as const;

export function withSkin(row: EmojiRow, tone: SkinTone): string {
  if (!tone || !row[4]) return row[0];
  return row[4].split("|")[tone - 1] ?? row[0];
}

/** Search names and keywords. Word-prefix matches rank above substring matches. */
export function searchEmoji(rows: readonly EmojiRow[], query: string, limit = 400): EmojiRow[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored: Array<[number, number, EmojiRow]> = [];
  rows.forEach((r, i) => {
    const name = r[1].toLowerCase();
    const words = ` ${r[2]}`;
    let score = 0;
    for (const t of terms) {
      if (name === t) score += 4;
      else if (name.startsWith(t)) score += 3;
      else if (words.includes(` ${t}`)) score += 2;
      else if (words.includes(t)) score += 1;
      else return;
    }
    scored.push([score, i, r]);
  });
  scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  return scored.slice(0, limit).map((s) => s[2]);
}

/**
 * Built-in stickers: emoji drawn with a white die-cut outline and shadow.
 * Original look, no image assets, nothing to license.
 */
export const STICKERS: ReadonlyArray<{ emoji: string; name: string }> = [
  ["👍", "thumbs up yes like"], ["👎", "thumbs down no"], ["❤️", "heart love"], ["🔥", "fire hot lit"],
  ["🎉", "party celebrate tada"], ["✅", "done check yes"], ["❌", "no cross wrong"], ["⭐", "star favorite"],
  ["💡", "idea bulb"], ["🚀", "rocket ship launch"], ["👀", "eyes look watching"], ["🙌", "hooray raise hands"],
  ["👏", "clap applause"], ["💯", "hundred perfect"], ["🤔", "thinking hmm"], ["😂", "laugh joy lol"],
  ["😍", "love eyes"], ["😎", "cool sunglasses"], ["🥳", "party face celebrate"], ["😮", "wow surprised"],
  ["😢", "sad cry"], ["😡", "angry mad"], ["🤯", "mind blown"], ["🙏", "thanks please pray"],
  ["💪", "strong muscle"], ["🏆", "trophy win"], ["🎯", "target goal bullseye"], ["📌", "pin pushpin"],
  ["⚠️", "warning caution"], ["❓", "question"], ["❗", "exclamation important"], ["💬", "comment speech"],
  ["📝", "note memo"], ["📅", "calendar date"], ["⏰", "alarm clock time deadline"], ["🐛", "bug"],
  ["🧠", "brain smart"], ["💎", "gem diamond"], ["🌈", "rainbow"], ["☕", "coffee break"],
  ["🍕", "pizza"], ["🎨", "art design palette"], ["🦄", "unicorn"], ["🐱", "cat"],
  ["🐶", "dog"], ["👋", "wave hello hi"], ["✨", "sparkles magic"], ["🌟", "glowing star"],
].map(([emoji, name]) => ({ emoji: emoji!, name: name! }));

export function searchStickers(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return STICKERS.filter((s) => terms.every((t) => s.name.includes(t)));
}

// ----------------------------- preferences -----------------------------
const RECENT_KEY = "lilboardz:emoji-recent";
const TONE_KEY = "lilboardz:emoji-tone";
const MAX_RECENT = 24;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export interface RecentItem { kind: "emoji" | "sticker"; emoji: string }

export function readRecent(): RecentItem[] {
  try {
    const v = JSON.parse(storage()?.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is RecentItem =>
      !!x && (x.kind === "emoji" || x.kind === "sticker") && typeof x.emoji === "string" && x.emoji.length <= 32,
    ).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function pushRecent(item: RecentItem) {
  const next = [item, ...readRecent().filter((r) => !(r.kind === item.kind && r.emoji === item.emoji))].slice(0, MAX_RECENT);
  try {
    storage()?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* storage full or blocked */ }
}

export function readTone(): SkinTone {
  const n = Number(storage()?.getItem(TONE_KEY));
  return (Number.isInteger(n) && n >= 0 && n <= 5 ? n : 0) as SkinTone;
}
export function writeTone(t: SkinTone) {
  try {
    storage()?.setItem(TONE_KEY, String(t));
  } catch { /* ignore */ }
}
