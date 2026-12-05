/**
 * Board-level fields in doc.getMap(META_MAP): name and icon.
 * Shared by the web app and the MCP server, so both read and write them the same way.
 */

export const MAX_BOARD_NAME = 200;

/**
 * Icons a board can show before its title, as stable ids. The web app draws each id as a line icon;
 * a fixed set keeps the field tiny and safe to render.
 */
export const BOARD_ICONS = [
  "bulb", "brain", "target", "rocket", "pin", "note", "clipboard", "chart", "trend", "map",
  "puzzle", "tools", "gear", "search", "flask", "palette", "pencil", "books", "folder", "calendar",
  "check", "star", "flame", "sprout", "globe", "home", "chat", "team", "heart", "party",
  "bug", "lock", "money", "cart", "music", "gamepad", "coffee", "pizza", "bolt", "rainbow",
] as const;
export type BoardIcon = (typeof BOARD_ICONS)[number];

/** Emoji that older versions stored, index-aligned with BOARD_ICONS. Read-only: never written. */
const LEGACY_EMOJI = [
  "💡", "🧠", "🎯", "🚀", "📌", "📝", "📋", "📊", "📈", "🗺️",
  "🧩", "🛠️", "⚙️", "🔍", "🧪", "🎨", "✏️", "📚", "🗂️", "📅",
  "✅", "⭐", "🔥", "🌱", "🌍", "🏠", "💬", "🤝", "❤️", "🎉",
  "🐛", "🔒", "💰", "🛒", "🎵", "🎮", "☕", "🍕", "⚡", "🌈",
] as const;

const ICON_SET: ReadonlySet<string> = new Set(BOARD_ICONS);
/** Legacy emoji (with variation selector 16 stripped) -> icon id. */
const LEGACY_ICONS: ReadonlyMap<string, BoardIcon> = new Map(
  LEGACY_EMOJI.map((e, i) => [stripVs16(e), BOARD_ICONS[i]!] as const),
);

function stripVs16(s: string): string {
  return s.replace(/\uFE0F/g, "");
}

/** A stored icon id, or "" when missing or unknown. Emoji stored by older versions map to their id. */
export function parseBoardIcon(v: unknown): BoardIcon | "" {
  if (typeof v !== "string") return "";
  if (ICON_SET.has(v)) return v as BoardIcon;
  return LEGACY_ICONS.get(stripVs16(v)) ?? "";
}

/** A stored name, trimmed to MAX_BOARD_NAME; "" when missing. */
export function parseBoardName(v: unknown): string {
  return typeof v === "string" ? v.slice(0, MAX_BOARD_NAME) : "";
}
