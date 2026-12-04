import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSignalingUrls } from "./src/sync/signaling";
const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Content Security Policy as a <meta> tag (GitHub Pages can't send headers).
 * Build only: Vite dev injects inline scripts that a strict CSP would block.
 * frame-ancestors can't be set via <meta>; set it as a header when self-hosting.
 */
function csp(): string {
  const signaling = parseSignalingUrls(process.env.VITE_SIGNALING_URLS);
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${signaling.join(" ")}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

const securityMeta = {
  name: "security-meta",
  apply: "build" as const,
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: csp() }, injectTo: "head-prepend" as const },
    { tag: "meta", attrs: { name: "referrer", content: "no-referrer" }, injectTo: "head-prepend" as const },
  ],
};

// BASE_PATH is "/open-board/" on GitHub Pages, "/" when self-hosted.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), securityMeta],
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        app: resolve(__dirname, "app/index.html"),
      },
    },
  },
  test: { environment: "jsdom" },
} as any);
