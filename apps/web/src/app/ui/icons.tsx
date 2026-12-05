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
  reverse: <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />,
  chevron: <path d="M7 10l5 5 5-5" />,
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  share: <path d="M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15.5 4.3a3.5 3.5 0 010 6.4M18 14.4c1.8.8 3 2.6 3 4.6" />,
  chat: <path d="M12 4c4.7 0 8.5 3.2 8.5 7.2s-3.8 7.2-8.5 7.2c-1 0-2-.1-2.9-.4L4.5 20l1.2-3.6C4.3 15 3.5 13.2 3.5 11.2 3.5 7.2 7.3 4 12 4zM8 11.5l2-2 2.5 3 3.5-3.5" />,
  record: <path d="M3.5 7.5h11v9h-11zM14.5 10.5l6-3v9l-6-3" />,
  timer: <path d="M12 21a7.5 7.5 0 100-15 7.5 7.5 0 000 15zM12 13.5V10M10 3h4M18.5 6.5l1.5-1.5" />,
  vote: <path d="M5 4.5h14v15H5zM9 12a2 2 0 104 0 2 2 0 00-4 0zM15 4.5v4" />,
  eyeoff: <path d="M4 4l16 16M10.6 6.1A9.6 9.6 0 0112 6c5 0 8.5 6 8.5 6a15 15 0 01-2.6 3.2M6.5 7.7C4.6 9.2 3.5 12 3.5 12s3.5 6 8.5 6c1.5 0 2.9-.5 4-1.2M10 10.2a2.5 2.5 0 003.8 3.3" />,
  note: <path d="M6 4.5h12v15H6zM9 3v3M15 3v3M9 10h6M9 13.5h6M9 17h4" />,
  collab: <path d="M7.5 20a5 5 0 100-10 5 5 0 000 10zM7.5 15v-2.2M6 8.5h3M15 5l1.5 4.5L20 6M18.5 13l2-1M14 3l.5 2" />,
  updates: <path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 19.5a2 2 0 004 0" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
  pause: <path d="M8 5v14M16 5v14" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  fullscreen: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
};

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {P[name]}
    </svg>
  );
}
