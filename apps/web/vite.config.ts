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

/**
 * Writes dist/.vite/chunk-modules.json (chunk file -> source modules), next to the manifest.
 * scripts/check-join-bundle.mjs uses it to prove the join page never ships the canvas engine.
 */
const chunkModules = {
  name: "chunk-modules",
  apply: "build" as const,
  generateBundle(this: { emitFile(f: { type: "asset"; fileName: string; source: string }): void }, _o: unknown, bundle: Record<string, { type: string; moduleIds?: string[] }>) {
    const out: Record<string, string[]> = {};
    for (const [file, chunk] of Object.entries(bundle)) {
      if (chunk.type !== "chunk") continue;
      out[file] = (chunk.moduleIds ?? []).map((id) => id.replace(/\\/g, "/").replace(__dirname.replace(/\\/g, "/") + "/", ""));
    }
    this.emitFile({ type: "asset", fileName: ".vite/chunk-modules.json", source: JSON.stringify(out, null, 1) });
  },
};

// BASE_PATH defaults to "/" (lilboardz.com custom domain and self-host).
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), securityMeta, chunkModules],
  build: {
    // dist/.vite/manifest.json: read by scripts/check-join-bundle.mjs.
    manifest: true,
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        app: resolve(__dirname, "app/index.html"),
        // Audience join page: must not load the canvas bundle (scripts/check-join-bundle.mjs).
        join: resolve(__dirname, "join/index.html"),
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
