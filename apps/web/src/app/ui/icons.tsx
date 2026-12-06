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
  more: (
    <>
      <circle cx="12" cy="5.5" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18.5" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  board: <path d="M4 5h16v11H4zM9 20l3-4 3 4M12 5V3.5" />,
  pencil: <path d="M5 19l.8-3.6L15.5 5.7a1.8 1.8 0 012.6 0l.2.2a1.8 1.8 0 010 2.6L8.6 18.2zM14 7.2l2.8 2.8" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  sliders: <path d="M6 4v5M6 13v7M12 4v9M12 17v3M18 4v3M18 11v9M4 11h4M10 15h4M16 9h4" />,
  access: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M7.5 9.5L12 10.5l4.5-1M12 10.5v3.5l-2.5 4M12 14l2.5 4" />
      <circle cx="12" cy="7" r="0.9" fill="currentColor" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.8v.2" />
    </>
  ),
  chevron: <path d="M10 7l5 5-5 5" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  shuffle: <path d="M4 7h3.5c4 0 5 10 9 10H20M17.5 14.5L20 17l-2.5 2.5M4 17h3.5c1.4 0 2.4-1.2 3.2-2.8M13.3 9.8C14.1 8.2 15.1 7 16.5 7H20M17.5 4.5L20 7l-2.5 2.5" />,
  mouse: <path d="M7 9a5 5 0 0110 0v6a5 5 0 01-10 0zM12 4v4.5" />,
  trackpad: <path d="M4.5 5.5h15v13h-15zM4.5 14.5h15M12 14.5v4" />,
  align: <path d="M4 4v16M8 7h11v4H8zM8 14h7v4H8z" />,
  bell: <path d="M6.5 16.5V11a5.5 5.5 0 0111 0v5.5l1.5 1.5H5zM10 20.5a2 2 0 004 0" />,
  motion: (
    <>
      <path d="M3.5 9h5M2.5 12h5M3.5 15h5" />
      <circle cx="15" cy="12" r="5" />
    </>
  ),
  contrast: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 010 17z" fill="currentColor" />
    </>
  ),
  keyboard: <path d="M3.5 7h17v10h-17zM7 10.5h.01M10.5 10.5h.01M14 10.5h.01M17 10.5h.01M8 14h8" />,
  grid: <path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" />,
  map: <path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13" />,
  fullscreen: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  export: <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 13v6.5h14V13" />,
  smile: (
    <>
      <path d="M19.5 11.2a8 8 0 11-6.7-7.1" />
      <path d="M8.5 14.5c1.8 2 5.2 2 7 0M9 10h.01M14.5 10h.01M18.5 3v5M16 5.5h5" />
    </>
  ),
  home: <path d="M4 11l8-6.5 8 6.5M6 9.5V19.5h12V9.5M10 19.5v-5h4v5" />,
  file: <path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  newboard: <path d="M5 4.5h14v15H5zM12 9v6M9 12h6" />,
  "line-straight": <path d="M5 19L19 5" />,
  "line-elbow": <path d="M5 19h7V5h7" />,
  "line-curved": <path d="M5 19C5 9 13 5 19 5" />,
  shapes: <path d="M4 4h7v7H4zM17.5 4.2l3.3 6.3h-6.6zM17.5 13.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM7.5 13l3.5 3.5-3.5 3.5L4 16.5z" />,
  sidebar: <path d="M4.5 5.5h15v13h-15zM9.5 5.5v13" />,
  star: <path d="M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7z" />,
  browse: <path d="M4 7.5h6l2 2h8v9H4zM4 7.5V5h6l2 2.5" />,
  search: <path d="M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20" />,
  folder: <path d="M3.5 6.5h6l2 2h9v10h-17z" />,
  dots: <path d="M6 12h.01M12 12h.01M18 12h.01" />,
  comment: <path d="M12 20.5a8.5 8.5 0 10-7.4-4.3L3.5 20.5l4.4-1a8.5 8.5 0 004.1 1zM8.5 10.5h7M8.5 13.5h4.5" />,
  image: <path d="M4.5 5.5h15v13h-15zM4.5 15.5l4-4 3.5 3.5 2.5-2.5 5 5M14.5 9.5h.01" />,
  emoji: <path d="M20 12a8 8 0 11-8-8M8.5 14a4 4 0 007 0M9 9.5h.01M14.5 9.5h.01M18 3v5M15.5 5.5h5" />,
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  "comment-add": <path d="M20.5 12a8.5 8.5 0 11-4-7.2M3.5 20.5l1.1-4.3M3.5 20.5l4.4-1M8.5 11h6M8.5 14h4M19 2.5v5M16.5 5h5" />,
  filter: <path d="M4 5h16l-6.2 7.6V19l-3.6-1.8v-4.6z" />,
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
  "chevron-down": <path d="M7 10l5 5 5-5" />,
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  share: <path d="M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15.5 4.3a3.5 3.5 0 010 6.4M18 14.4c1.8.8 3 2.6 3 4.6" />,
  chat: <path d="M12 4c4.7 0 8.5 3.2 8.5 7.2s-3.8 7.2-8.5 7.2c-1 0-2-.1-2.9-.4L4.5 20l1.2-3.6C4.3 15 3.5 13.2 3.5 11.2 3.5 7.2 7.3 4 12 4zM8 11.5l2-2 2.5 3 3.5-3.5" />,
  record: <path d="M3.5 7.5h11v9h-11zM14.5 10.5l6-3v9l-6-3" />,
  camera: <path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3 3 0 100-6 3 3 0 000 6z" />,
  sound: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" />,
  mic: <path d="M12 3.5a3 3 0 013 3v5a3 3 0 01-6 0v-5a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v3.5M9 20.5h6" />,
  micOff: <path d="M15 10V6.5a3 3 0 00-5.8-1.1M9 9v2.5a3 3 0 004.6 2.5M6 11a6 6 0 009.6 4.8M18 11a6 6 0 01-.4 2.1M12 17v3.5M9 20.5h6M4 4l16 16" />,
  soundOff: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.5l5 5M20.5 9.5l-5 5" />,
  timer: <path d="M12 21a7.5 7.5 0 100-15 7.5 7.5 0 000 15zM12 13.5V10M10 3h4M18.5 6.5l1.5-1.5" />,
  vote: <path d="M5 4.5h14v15H5zM9 12a2 2 0 104 0 2 2 0 00-4 0zM15 4.5v4" />,
  eyeoff: <path d="M4 4l16 16M10.6 6.1A9.6 9.6 0 0112 6c5 0 8.5 6 8.5 6a15 15 0 01-2.6 3.2M6.5 7.7C4.6 9.2 3.5 12 3.5 12s3.5 6 8.5 6c1.5 0 2.9-.5 4-1.2M10 10.2a2.5 2.5 0 003.8 3.3" />,
  note: <path d="M6 4.5h12v15H6zM9 3v3M15 3v3M9 10h6M9 13.5h6M9 17h4" />,
  collab: <path d="M7.5 20a5 5 0 100-10 5 5 0 000 10zM7.5 15v-2.2M6 8.5h3M15 5l1.5 4.5L20 6M18.5 13l2-1M14 3l.5 2" />,
  updates: <path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 19.5a2 2 0 004 0" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
  pause: <path d="M8 5v14M16 5v14" />,
  "step-forward": <path d="M6 5.5v13l9-6.5zM18 5.5v13" />,
  "step-back": <path d="M18 5.5v13l-9-6.5zM6 5.5v13" />,
  loop: <path d="M4.5 12a6 6 0 016-6h8M15.5 3l3 3-3 3M19.5 12a6 6 0 01-6 6h-8M8.5 21l-3-3 3-3" />,
  dim: <path d="M12 20.5a8.5 8.5 0 100-17zM12 3.5a8.5 8.5 0 010 17" />,
  follow: <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M12 16a4 4 0 100-8 4 4 0 000 8zM12 13a1 1 0 100-2 1 1 0 000 2z" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  poll: <path d="M4.5 19.5h15M7.5 16v-5M12 16V6.5M16.5 16V9" />,
  history: <path d="M4.5 12a7.5 7.5 0 102.2-5.3L4.5 9M4.5 4.5V9H9M12 8v4.2l2.8 1.8" />,
  expand: <path d="M13.5 4.5h6v6M19.5 4.5l-6.5 6.5M10.5 19.5h-6v-6M4.5 19.5l6.5-6.5" />,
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
