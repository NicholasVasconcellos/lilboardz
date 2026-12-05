/**
 * Board-level fields in doc.getMap(META_MAP): name and icon.
 * Shared by the web app and the MCP server, so both read and write them the same way.
 */

export const MAX_BOARD_NAME = 200;

/** Icons a board can show before its title. A fixed set keeps the field tiny and safe to render. */
export const BOARD_ICONS = [
  "💡", "🧠", "🎯", "🚀", "📌", "📝", "📋", "📊", "📈", "🗺️",
  "🧩", "🛠️", "⚙️", "🔍", "🧪", "🎨", "✏️", "📚", "🗂️", "📅",
  "✅", "⭐", "🔥", "🌱", "🌍", "🏠", "💬", "🤝", "❤️", "🎉",
  "🐛", "🔒", "💰", "🛒", "🎵", "🎮", "☕", "🍕", "⚡", "🌈",
] as const;
export type BoardIcon = (typeof BOARD_ICONS)[number];

const ICON_SET: ReadonlySet<string> = new Set(BOARD_ICONS);

/** A stored icon, or "" when missing or not one of BOARD_ICONS. */
export function parseBoardIcon(v: unknown): BoardIcon | "" {
  return typeof v === "string" && ICON_SET.has(v) ? (v as BoardIcon) : "";
}

/** A stored name, trimmed to MAX_BOARD_NAME; "" when missing. */
export function parseBoardName(v: unknown): string {
  return typeof v === "string" ? v.slice(0, MAX_BOARD_NAME) : "";
}
