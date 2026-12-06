import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
// Relative source import (not "@open-board/schema"): Vite bundles local files
// into the config, while a workspace package would be loaded by bare Node.
import { parseSignalingUrls } from "../../packages/schema/src/room";
import { EMBED_FRAME_HOSTS } from "../../packages/schema/src/embedHosts";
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
    // GIPHY: GIF previews (img) and board GIFs (looping MP4 video). See src/app/emoji/giphy.ts.
    "img-src 'self' data: blob: https://*.giphy.com",
    "media-src 'self' https://i.giphy.com",
    "font-src 'self'",
    `connect-src 'self' https://api.giphy.com ${signaling.join(" ")}`,
    "worker-src 'self' blob:",
    // Web embeds (src/app/engine/embedLayer.ts). Any https site may be framed, because users can embed any URL;
    // the gates are parseRecord (EmbedSource) and the iframe sandbox. VITE_EMBED_ANY_URL=false allows only built-in providers.
    `frame-src ${process.env.VITE_EMBED_ANY_URL === "false" ? EMBED_FRAME_HOSTS.map((h) => `https://${h}`).join(" ") : "https:"}`,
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

// BASE_PATH defaults to "/" (lilboardz.com custom domain and self-host).
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), securityMeta],
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        app: resolve(__dirname, "app/index.html"),
        // Static marketing pages: plain HTML + shared CSS, no JS.
        faq: resolve(__dirname, "faq/index.html"),
        vsExcalidraw: resolve(__dirname, "vs/excalidraw/index.html"),
        vsTldraw: resolve(__dirname, "vs/tldraw/index.html"),
        vsMiro: resolve(__dirname, "vs/miro/index.html"),
        vsFigjam: resolve(__dirname, "vs/figjam/index.html"),
        selfHosted: resolve(__dirname, "self-hosted-whiteboard/index.html"),
        brainstorming: resolve(__dirname, "brainstorming/index.html"),
        retrospective: resolve(__dirname, "retrospective/index.html"),
        shortcuts: resolve(__dirname, "shortcuts/index.html"),
      },
    },
  },
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"] },
} as any);
