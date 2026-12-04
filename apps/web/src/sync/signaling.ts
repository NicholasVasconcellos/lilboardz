/**
 * Signaling servers for y-webrtc. Shared by the app and vite.config.ts (CSP connect-src).
 * Override with VITE_SIGNALING_URLS="wss://a.example,wss://b.example".
 */
export const DEFAULT_SIGNALING = ["wss://y-webrtc-eu.fly.dev"];

export function parseSignalingUrls(raw: string | undefined): string[] {
  if (!raw) return DEFAULT_SIGNALING;
  const urls = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^wss:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(s));
  return urls.length ? urls : DEFAULT_SIGNALING;
}
