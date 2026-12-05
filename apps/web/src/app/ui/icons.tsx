import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  select: <path d="M6 3.5l12 7.2-5.4 1.3L10 18z" />,
  hand: (
    <path d="M8 12.5V6a1.5 1.5 0 013 0v5.5M11 11V4.5a1.5 1.5 0 013 0V11M14 11V6a1.5 1.5 0 013 0v7.5c0 3.9-2.6 6.5-6 6.5-2.4 0-3.9-1.1-5.2-3.2L4 13.5a1.5 1.5 0 012.5-1.6L8 14" />
  ),
  sticky: <path d="M4.5 4.5h15v9.5l-5.5 5.5H4.5zM14 19.5V14h5.5" />,
  text: <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  rectangle: <rect x="4" y="6" width="16" height="12" rx="1" />,
  rounded: <rect x="4" y="6" width="16" height="12" rx="4" />,
  ellipse: <ellipse cx="12" cy="12" rx="8.5" ry="6.5" />,
  triangle: <path d="M12 4.5l8.5 15h-17z" />,
  diamond: <path d="M12 3.5l8.5 8.5-8.5 8.5L3.5 12z" />,
  arrow: <path d="M5 19L19 5M10 5h9v9" />,
  draw: <path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5zM14 7l3 3" />,
  eraser: <path d="M8 20h11M5.6 14.6l8.2-8.2a2 2 0 012.8 0l2 2a2 2 0 010 2.8L12 17.8 9.8 20H9z" />,
  frame: <path d="M7.5 3.5v17M16.5 3.5v17M3.5 7.5h17M3.5 16.5h17" />,
  undo: <path d="M9 14L4 9l5-5M4 9h10a5.5 5.5 0 010 11h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a5.5 5.5 0 000 11h3" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5.5M13.5 11v5.5" />,
  front: <path d="M9 9h11v11H9zM4 15V4h11" />,
  back: <path d="M4 4h11v11H4zM9 20h11V9" />,
  duplicate: <path d="M8 8h12v12H8zM16 4H4v12" />,
  fit: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  "line-straight": <path d="M5 19L19 5" />,
  "line-elbow": <path d="M5 19h7V5h7" />,
  "line-curved": <path d="M5 19C5 9 13 5 19 5" />,
  sidebar: <path d="M4.5 5.5h15v13h-15zM9.5 5.5v13" />,
  home: <path d="M4.5 10.5L12 4.5l7.5 6v9h-5v-5.5h-5v5.5h-5z" />,
  star: <path d="M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7z" />,
  browse: <path d="M4 7.5h6l2 2h8v9H4zM4 7.5V5h6l2 2.5" />,
  search: <path d="M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20" />,
  folder: <path d="M3.5 6.5h6l2 2h9v10h-17z" />,
  dots: <path d="M6 12h.01M12 12h.01M18 12h.01" />,
  comment: <path d="M12 20.5a8.5 8.5 0 10-7.4-4.3L3.5 20.5l4.4-1a8.5 8.5 0 004.1 1zM8.5 10.5h7M8.5 13.5h4.5" />,
  image: <path d="M4.5 5.5h15v13h-15zM4.5 15.5l4-4 3.5 3.5 2.5-2.5 5 5M14.5 9.5h.01" />,
  emoji: <path d="M20 12a8 8 0 11-8-8M8.5 14a4 4 0 007 0M9 9.5h.01M14.5 9.5h.01M18 3v5M15.5 5.5h5" />,
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  recent: <path d="M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM12 7.5V12l3 2" />,
  "cat-people": <path d="M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM8.5 14a4.5 4.5 0 007 0M9 9.5v.5M15 9.5v.5" />,
  "cat-nature": <path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7" />,
  "cat-food": <path d="M4.5 11a7.5 5.5 0 0115 0zM4 14h16M5 17h14a0 0 0 01-1.5 2.5h-11A2 2 0 015 17z" />,
  "cat-activities": <path d="M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM12 8.5l3 2.2-1.1 3.5h-3.8L9 10.7zM12 3.5v5M15 10.7l4.8-1.5M13.9 14.2l3 4M10.1 14.2l-3 4M9 10.7L4.2 9.2" />,
  "cat-travel": <path d="M6 4.5h12a1.5 1.5 0 011.5 1.5v11H4.5V6A1.5 1.5 0 016 4.5zM4.5 11.5h15M7 17v2.5M17 17v2.5M8 14.5h.01M16 14.5h.01" />,
  "cat-objects": <path d="M9 17.5h6M10 20.5h4M12 3.5a5.5 5.5 0 00-3 10.1V17h6v-3.4a5.5 5.5 0 00-3-10.1z" />,
  "cat-symbols": <path d="M12 19.5l-6.4-6.2a4 4 0 015.7-5.6l.7.7.7-.7a4 4 0 015.7 5.6z" />,
  "cat-flags": <path d="M5.5 20.5v-16M5.5 4.5h11l-2 4 2 4h-11" />,
  reverse: <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />,
};

export function Icon({ name, size = 22, filled = false }: { name: string; size?: number; filled?: boolean }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor"
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {P[name]}
    </svg>
  );
}
