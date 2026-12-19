import type { ReactNode } from "react";
import type { BoardIcon } from "@open-board/schema";

/**
 * Line art for board icons (the ids in BOARD_ICONS), drawn on a 24x24 grid in the same stroke style
 * as icons.tsx. Labels are what screen readers and tooltips say.
 */
const dot = (cx: number, cy: number, r = 1.1) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;

export const BOARD_ICON_DEFS: Record<BoardIcon, { label: string; path: ReactNode }> = {
  bulb: { label: "Idea", path: <path d="M9 17.5h6M10 20.5h4M12 3.5a5.5 5.5 0 00-3 10.1V17h6v-3.4a5.5 5.5 0 00-3-10.1z" /> },
  brain: {
    label: "Brain",
    path: (
      <path d="M12 5C10.6 3.2 7.6 3.6 7.2 6 4.8 6 3.8 8.6 5 10.2 3.3 11.5 3.8 14.6 6 15.2 6 18 9.4 19.8 12 18.6zM12 5c1.4-1.8 4.4-1.4 4.8 1 2.4 0 3.4 2.6 2.2 4.2 1.7 1.3 1.2 4.4-1 5 0 2.8-3.4 4.6-6 3.4M8 10.5c1.2 0 2 .7 2 1.8M16 10.5c-1.2 0-2 .7-2 1.8M8.6 15c.8-.6 1.8-.6 2.4 0M15.4 15c-.8-.6-1.8-.6-2.4 0" />
    ),
  },
  target: {
    label: "Target",
    path: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4.8" />
        {dot(12, 12, 1.4)}
      </>
    ),
  },
  rocket: {
    label: "Rocket",
    path: (
      <>
        <path d="M12 2.8c3.1 2.6 4.1 6.4 3.4 11.7H8.6C7.9 9.2 8.9 5.4 12 2.8zM8.7 11.2L5.5 14.8V18l3.4-1.8M15.3 11.2l3.2 3.6V18l-3.4-1.8M10.5 17.5l1.5 3.5 1.5-3.5" />
        <circle cx="12" cy="9" r="1.6" />
      </>
    ),
  },
  pin: { label: "Pin", path: <path d="M8.5 3.5h7M10 3.5v5.2L6.8 12.5h10.4L14 8.7V3.5M12 12.5v8" /> },
  note: {
    label: "Note",
    path: <path d="M17.5 13v6.5h-13v-15H11M7.5 12.5h4.5M7.5 16h6.5M18.6 3.6a1.6 1.6 0 012.3 2.3l-7.1 7.1-3 .7.7-3z" />,
  },
  clipboard: { label: "Clipboard", path: <path d="M8.5 5H5.5v16h13V5h-3M9 3.5h6V7H9zM8.5 11.5h7M8.5 15h7M8.5 18.5h4" /> },
  chart: { label: "Bar chart", path: <path d="M3 20h18M5 12h3.2v8H5zM10.4 5h3.2v15h-3.2zM15.8 9h3.2v11h-3.2z" /> },
  trend: { label: "Trend", path: <path d="M4 4v16h16M7.5 15.5l4-4.5 3 3 5-6.5M15.5 7.5h4v4" /> },
  map: { label: "Map", path: <path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13" /> },
  puzzle: { label: "Puzzle", path: <path d="M4 7.5h4.2a2.3 2.3 0 114.6 0H17v4.2a2.3 2.3 0 110 4.6v4.2H4z" /> },
  tools: {
    label: "Tools",
    path: <path d="M14.8 3.5a5 5 0 00-4.5 7l-6 6a2.1 2.1 0 003 3l6-6a5 5 0 007-4.5l-3 3-3-.5-.5-3z" />,
  },
  gear: {
    label: "Settings",
    path: (
      <>
        <path d="M18.5 10L20.9 10.4 20.9 13.6 18.5 14 18 15.2 19.4 17.1 17.1 19.4 15.2 18 14 18.5 13.6 20.9 10.4 20.9 10 18.5 8.8 18 6.9 19.4 4.6 17.1 6 15.2 5.5 14 3.1 13.6 3.1 10.4 5.5 10 6 8.8 4.6 6.9 6.9 4.6 8.8 6 10 5.5 10.4 3.1 13.6 3.1 14 5.5 15.2 6 17.1 4.6 19.4 6.9 18 8.8z" />
        <circle cx="12" cy="12" r="2.8" />
      </>
    ),
  },
  search: { label: "Search", path: <path d="M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20" /> },
  flask: {
    label: "Experiment",
    path: <path d="M9 3.5h6M10.2 3.5v6.2L4.8 18.6a1.3 1.3 0 001.1 1.9h12.2a1.3 1.3 0 001.1-1.9l-5.4-8.9V3.5M7.4 14.5h9.2" />,
  },
  palette: {
    label: "Palette",
    path: (
      <>
        <path d="M12 3.5a8.5 8.5 0 000 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.8 0-1 .8-1.5 1.8-1.5h2.2a3.7 3.7 0 003.7-3.7C20.5 6.8 16.7 3.5 12 3.5z" />
        {dot(7.6, 11.5)}
        {dot(9.3, 7.6)}
        {dot(13.8, 7.2)}
      </>
    ),
  },
  pencil: { label: "Pencil", path: <path d="M5 19l.8-3.6L15.5 5.7a1.8 1.8 0 012.6 0l.2.2a1.8 1.8 0 010 2.6L8.6 18.2zM14 7.2l2.8 2.8" /> },
  books: { label: "Books", path: <path d="M4 4.5h4v15H4zM8 7h4v12.5H8zM12.6 7.6l3.8-1.1 3.7 12.6-3.8 1.1zM4 8h4M8 10h4" /> },
  folder: { label: "Folder", path: <path d="M3.5 6.5h6l2 2h9v10h-17z" /> },
  calendar: {
    label: "Calendar",
    path: (
      <>
        <path d="M4.5 6h15v14h-15zM4.5 10h15M8.5 3.5v4M15.5 3.5v4" />
        {dot(8.5, 13.5, 1)}
        {dot(12, 13.5, 1)}
        {dot(15.5, 13.5, 1)}
        {dot(8.5, 17, 1)}
        {dot(12, 17, 1)}
      </>
    ),
  },
  check: {
    label: "Done",
    path: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="4" />
        <path d="M8.2 12.3l2.6 2.6 5-5.4" />
      </>
    ),
  },
  star: { label: "Star", path: <path d="M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7z" /> },
  flame: {
    label: "Fire",
    path: (
      <path d="M12 21c-3.6 0-6.5-2.6-6.5-6.2 0-3.4 2.4-5.4 3.6-8.3.6 1.6 1.4 2.7 2.4 3.3.3-3 1.5-5.4 3.3-6.8-.2 2.6.9 4.4 2.3 6.2 1 1.4 1.4 3 1.4 4.8 0 3.6-2.9 7-6.5 7zM12 21c-1.5 0-2.7-1.1-2.7-2.6 0-1.4 1-2.3 2.7-3.9 1.7 1.6 2.7 2.5 2.7 3.9 0 1.5-1.2 2.6-2.7 2.6z" />
    ),
  },
  sprout: {
    label: "Sprout",
    path: <path d="M12 20.5V11M12 13.5C12 9.8 9.6 7.5 5 7.5c0 3.8 2.6 6 7 6zM12 11c0-3.4 2.3-5.5 7-5.5 0 3.6-2.5 5.5-7 5.5zM7.5 20.5h9" />,
  },
  globe: {
    label: "Globe",
    path: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M3.5 12h17M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5s1.2-6.1 3.5-8.5z" />
      </>
    ),
  },
  home: { label: "Home", path: <path d="M4 11l8-6.5 8 6.5M6 9.5V19.5h12V9.5M10 19.5v-5h4v5" /> },
  chat: {
    label: "Chat",
    path: (
      <>
        <path d="M5.5 4.5h13a2 2 0 012 2v8.5a2 2 0 01-2 2H11l-4.5 3.5V17h-1a2 2 0 01-2-2V6.5a2 2 0 012-2z" />
        {dot(8.5, 10.8)}
        {dot(12, 10.8)}
        {dot(15.5, 10.8)}
      </>
    ),
  },
  team: {
    label: "Team",
    path: <path d="M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15.5 4.3a3.5 3.5 0 010 6.4M18 14.4c1.8.8 3 2.6 3 4.6" />,
  },
  heart: { label: "Heart", path: <path d="M12 20l-7.1-6.9a4.6 4.6 0 016.5-6.5l.6.6.6-.6a4.6 4.6 0 016.5 6.5z" /> },
  party: {
    label: "Celebration",
    path: (
      <>
        <path d="M4 20l4.5-12 7.5 7.5zM14 3.5V6M20.5 10H18M19 5l-2.5 2.5" />
        {dot(10.5, 5)}
        {dot(19, 14)}
      </>
    ),
  },
  bug: {
    label: "Bug",
    path: (
      <path d="M12 7.5c2.8 0 4.5 2.4 4.5 5.5v1.5a4.5 4.5 0 01-9 0V13c0-3.1 1.7-5.5 4.5-5.5zM9.5 8.3a2.5 2.5 0 015 0M12 11v8M7.5 12.5H4M20 12.5h-3.5M7.7 16.5l-3 1.8M16.3 16.5l3 1.8M8 9.5L5.5 7.5M16 9.5l2.5-2" />
    ),
  },
  lock: { label: "Lock", path: <path d="M5.5 10.5h13v10h-13zM8 10.5V7.5a4 4 0 018 0v3M12 14.5v2.5" /> },
  money: {
    label: "Money",
    path: (
      <>
        <rect x="2.8" y="6.5" width="18.4" height="11" rx="1.5" />
        <circle cx="12" cy="12" r="2.6" />
        <path d="M6.3 10v4M17.7 10v4" />
      </>
    ),
  },
  cart: {
    label: "Cart",
    path: (
      <>
        <path d="M3 4.5h2.5L7.7 15h10.1l2-7.5H6.3" />
        <circle cx="9.3" cy="19" r="1.4" />
        <circle cx="16.5" cy="19" r="1.4" />
      </>
    ),
  },
  music: {
    label: "Music",
    path: (
      <>
        <path d="M9 18V5.5l10-2V16M9 9l10-2" />
        <circle cx="6.8" cy="18" r="2.2" />
        <circle cx="16.8" cy="16" r="2.2" />
      </>
    ),
  },
  gamepad: {
    label: "Game",
    path: (
      <>
        <path d="M7 7.5h10a4.5 4.5 0 014.4 5.4l-.8 4a2.5 2.5 0 01-4.4 1.1L14 15.5h-4L7.8 18a2.5 2.5 0 01-4.4-1.1l-.8-4A4.5 4.5 0 017 7.5zM7.5 10.3v3.4M5.8 12h3.4" />
        {dot(15.2, 11)}
        {dot(17.4, 13)}
      </>
    ),
  },
  coffee: {
    label: "Coffee",
    path: <path d="M4.5 9.5h11v4.5a5 5 0 01-5 5h-1a5 5 0 01-5-5zM15.5 11h1.5a2.5 2.5 0 010 5h-1.7M8 3.5c-.8 1 .8 2 0 3.5M11.5 3.5c-.8 1 .8 2 0 3.5M4 21h12" />,
  },
  pizza: {
    label: "Pizza",
    path: (
      <>
        <path d="M12 21L3.8 6.3c5.2-3 11.2-3 16.4 0zM5.5 9.3c4.2-2.3 8.8-2.3 13 0" />
        {dot(10, 12, 1.2)}
        {dot(14.2, 11.8, 1.2)}
        {dot(12, 15.8, 1.2)}
      </>
    ),
  },
  bolt: { label: "Lightning", path: <path d="M13.5 3L5 13.5h6.5L10.5 21 19 10.5h-6.5z" /> },
  rainbow: { label: "Rainbow", path: <path d="M3 17.5a9 9 0 0118 0M6.5 17.5a5.5 5.5 0 0111 0M10 17.5a2 2 0 014 0" /> },
};

export function boardIconLabel(id: BoardIcon): string {
  return BOARD_ICON_DEFS[id].label;
}

export function BoardIconGlyph({ id, size = 20 }: { id: BoardIcon; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {BOARD_ICON_DEFS[id].path}
    </svg>
  );
}
