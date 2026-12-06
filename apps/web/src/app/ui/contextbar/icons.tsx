import type { ReactNode } from "react";

/** Icons for the context toolbar (24x24, stroke). */
const P: Record<string, ReactNode> = {
  convert: <path d="M5 9h12l-3-3M19 15H7l3 3" />,
  chevron: <path d="M7 10l5 5 5-5" />,
  bold: <path d="M7 5h6a3.5 3.5 0 010 7H7zM7 12h7a3.5 3.5 0 010 7H7z" />,
  italic: <path d="M10 5h8M6 19h8M14 5l-4 14" />,
  underline: <path d="M7 4v7a5 5 0 0010 0V4M5 20h14" />,
  strike: <path d="M4 12h16M16.5 7.5C16 5.8 14.3 5 12 5 9.5 5 7.5 6.2 7.5 8.3c0 1.4.9 2.4 2.6 3.1M8 16.5c.6 1.7 2.3 2.5 4.3 2.5 2.6 0 4.5-1.3 4.5-3.4 0-.7-.2-1.3-.6-1.8" />,
  autofit: <path d="M3 4h18v16H3zM8.5 16l3.5-8 3.5 8M9.8 13h4.4" />,
  "align-start": <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  "align-middle": <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  "align-end": <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  link: <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />,
  "text-color": <path d="M7 16l5-12 5 12M8.7 12h6.6" />,
  highlight: <path d="M14.5 4.5l5 5-7 7H8v-4.5zM8 16.5L5.5 19" />,
  comment: <path d="M5 5h14a1 1 0 011 1v10a1 1 0 01-1 1h-8l-4 3v-3H5a1 1 0 01-1-1V6a1 1 0 011-1zM8.5 11h.01M12 11h.01M15.5 11h.01" />,
  lock: <path d="M6.5 11h11v8.5h-11zM8.5 11V8a3.5 3.5 0 017 0v3" />,
  connect: <><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="5.5" r="2.5" /><path d="M7.5 16.5l8-8M11 8.5h4.5V13" /></>,
  group: <><path d="M4 4h16v16H4z" strokeDasharray="2 3" /><path d="M7.5 7.5h5v5h-5zM11.5 11.5h5v5h-5z" /></>,
  ungroup: <path d="M4 4h7v7H4zM13 13h7v7h-7z" />,
  unlock: <path d="M6.5 11h11v8.5h-11zM8.5 11V8a3.5 3.5 0 016.8-1.2" />,
  more: <path d="M12 5.5h.01M12 12h.01M12 18.5h.01" />,
  "border-none": <path d="M5 5l14 14M4 4h16v16H4z" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" />,
  play: <path d="M8 5.5v13l11-6.5z" />,
  "sticky-shape": <path d="M4.5 4.5h15v9.5l-5.5 5.5H4.5zM14 19.5V14h5.5" />,
  "text-shape": <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  move: <path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />,
  arrange: <path d="M4 4v16M8 7h8v4H8zM8 14h12v4H8z" />,
  "al-left": <path d="M4 4v16M8 7h8v4H8zM8 14h12v4H8z" />,
  "al-center": <path d="M12 4v16M8 7h8v4H8zM6 14h12v4H6z" />,
  "al-right": <path d="M20 4v16M8 7h8v4H8zM4 14h12v4H4z" />,
  "al-top": <path d="M4 4h16M7 8h4v8H7zM14 8h4v12h-4z" />,
  "al-middle": <path d="M4 12h16M7 8h4v8H7zM14 6h4v12h-4z" />,
  "al-bottom": <path d="M4 20h16M7 8h4v8H7zM14 4h4v12h-4z" />,
  "dist-h": <path d="M4 4v16M20 4v16M10 8h4v8h-4z" />,
  "dist-v": <path d="M4 4h16M4 20h16M8 10h8v4H8z" />,
  tidy: <path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z" />,
  "flow-right": <path d="M3 9h6v6H3zM15 9h6v6h-6zM9 12h6M13 10l2 2-2 2" />,
  "flow-down": <path d="M9 3h6v6H9zM9 15h6v6H9zM12 9v6M10 13l2 2 2-2" />,
};

export function CbIcon({ name, size = 20, color }: { name: string; size?: number; color?: string }) {
  const dots = name === "more" || name === "comment";
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={dots && name === "more" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {P[name]}
      {color && <rect x="5" y="19.5" width="14" height="3" rx="1" fill={color} stroke="none" />}
    </svg>
  );
}
