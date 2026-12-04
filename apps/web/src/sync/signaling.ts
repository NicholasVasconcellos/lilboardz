/**
 * Signaling servers for y-webrtc. Shared by the app and vite.config.ts (CSP connect-src).
 * Override with VITE_SIGNALING_URLS="wss://a.example,wss://b.example".
 */
export { DEFAULT_SIGNALING, SIGNALING, parseSignalingUrls } from "@open-board/schema";
