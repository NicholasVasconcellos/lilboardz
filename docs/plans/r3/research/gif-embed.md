# R3 research: Embed GIFs on the board

Assumption: Nick's "embed gi" means **embed GIFs**. The other reading, "embed generic iframes/links", is covered briefly at the end.

## TL;DR

Most of this already ships. A `gif` shape type exists. It stores only a GIPHY media id and plays as a looping muted MP4 drawn onto the canvas. The UI has GIPHY search in the emoji picker, the CSP allows GIPHY, and MCP can already create GIFs. The gaps:
1. Pasting or dropping a GIPHY link doesn't make a GIF (a pasted URL becomes a sticky note).
2. GIFs ignore Reduce motion, both the app pref and the OS setting.
3. GIF search is dead without a build-time key. There's no fallback way in.
4. GIPHY terms questions: we rebuild media URLs and use the full-size `giphy.mp4`.
5. No upload of your own .gif files. There's no image or asset shape at all.
6. MCP has no GIF search, so an agent has to already know a media id.

R3 scope should be items 1, 2, 4 and 6 (small). Item 5 (uploads) is a separate, bigger feature that needs asset storage.

## Current state (file:line)

- **Schema:** `packages/schema/src/index.ts:178-191`. `GIF_PROVIDERS=["giphy"]`, `GifId` is `/^[A-Za-z0-9]{4,64}$/`, `GifProps {w,h,provider,gifId,alt}`, and `gifMediaUrl(id, "mp4"|"gif"|"webp")` builds `https://i.giphy.com/media/<id>/giphy.<fmt>`. The union member is at `:202`. Tests are in `index.test.ts:59-76` ("stores an id, never a URL").
- **Search client:** `apps/web/src/app/emoji/giphy.ts`.
  - The key comes from `VITE_GIPHY_API_KEY`, set at build time. It ships in the bundle, which is public by design.
  - Requests use `rating=g`, `referrerPolicy:no-referrer` and `credentials:omit`.
  - `safePreviewUrl` only allows `*.giphy.com` over https.
  - The Pages build reads the repo variable `GIPHY_API_KEY` (`.github/workflows/pages.yml:37-38`, README:23).
- **Picker:** `apps/web/src/app/ui/EmojiPicker.tsx`. It has a GIFs tab (`:120`, `GifPanel :338`) and a GIF strip in the All tab (`:376`). The "Powered by GIPHY" attribution is at `:370` and `:380`. With no key, the tab shows how to enable it (`:345`). The toolbar entry is "Emoji, stickers & GIFs" (`ui/Toolbar.tsx:48`), which is the `emoji` tool in `prefs/toolbarLayout.ts:9`.
- **Insert:** `engine/editor.ts:1855-1880` `insertMedia()`. A placed GIF is about 240 screen px wide and keeps the hit's aspect ratio. The record is validated with `parseRecord`. Tests: `editor.test.ts:240-262`.
- **Animation:** `engine/media.ts:126-255`.
  - Each GIF id gets one hidden `<video muted loop playsInline crossOrigin=anonymous>`, drawn with `drawImage` every frame.
  - The LRU cap is `MAX_GIFS=64`. Videos still on screen are never evicted (`:147-193`).
  - Off-screen videos are paused in `endMediaFrame()` (`:208-213`).
  - The editor re-renders at about 15 fps while any GIF is visible (`editor.ts:1212-1218`, 66 ms timer).
  - Render hook: `render.ts:610`. `env.animate` is hard-coded `true` at `editor.ts:1183`.
  - Tests: `media.test.ts:17-47`.
- **Is animated GIF playback on canvas supported? Yes.** Avoiding the `.gif` `<img>` path is deliberate: `drawImage(<img gif>)` only animates in some browsers. MP4 through `<video>` animates in every browser and is about 5-10x smaller. Neither ImageDecoder nor a DOM overlay is needed.
- **Export:** PNG uses `stillMedia` (`export.ts:56`): the current frame, or a placeholder, and it never loads anything. SVG links to the remote `giphy.gif` (`export.ts:228-231`).
- **CSP:** `apps/web/vite.config.ts:20-24`. `img-src https://*.giphy.com`, `media-src https://i.giphy.com`, `connect-src https://api.giphy.com`, `frame-src 'none'`. A `<meta name=referrer content=no-referrer>` tag is also set.
- **MCP:**
  - `packages/mcp/src/schema.ts:57,74,79`: `gif` is in `SHAPE_TYPES`, with defaults `{w:240,h:180,provider:'giphy',alt:''}`.
  - The code-mode typings document it (`codemode/typings.ts:29`).
  - `find` matches on `alt` (`board/api.ts:657`).
  - Test: `packages/mcp/test/store.test.ts:29-42`.
  - There's no search tool; the full tool list is in `tools.ts:208-725`.
- **Paste:** `editor.ts:2476-2485` `onPaste` handles records, then SVG, then `pasteLines`. A pasted GIPHY URL becomes a sticky containing the URL.
- **Drop:** `ui/App.tsx:248-275` accepts a `.openboard` file, SVGs, or a pack import. A dropped `.gif` goes to the pack importer and fails.
- **Uploads:** there's no image or asset shape. The only image upload is comment attachments (`comments/image.ts`). Those are re-encoded to a JPEG data URL capped at `MAX_COMMENT_IMAGE=400_000` chars (`packages/schema/src/comments.ts:18`), so animation is lost.

## Web research

- **Miro:** GIFs come from the "Stickers, Emoji and GIFs" panel's GIFs tab, with search and drag onto the board. GIPHY and KLIPY apps exist in Miro's marketplace. You can also upload a .gif as an image, and it plays. FigJam is similar: stickers plus a GIPHY widget, and it plays uploaded GIFs. Our picker already matches the main flow.
- **Tenor is gone.** Google stopped new Tenor API sign-ups in Jan 2026 and shut the API down on 2026-06-30. Don't add Tenor. GIPHY is the realistic provider. KLIPY is an emerging alternative and could be a second `GIF_PROVIDERS` entry later.
- **GIPHY API terms:**
  - Every key starts as a *beta* key: 100 calls/hour, which is per key, not per user. A public site will hit that quickly. A *production* key needs an app review (screenshots) through the dashboard.
  - "Powered By GIPHY" must be shown wherever the API is used. We do this.
  - Requests must come straight from the client (no proxying). A key in client JS is the expected model.
  - Don't cache or store API responses, media URLs or media copies. Don't strip or modify media URLs, including their query params.
  - GIPHY recommends MP4 for GIFs. Previews should use fixed_width/height renditions. When bandwidth matters, use `downsized_small` (200 kB) or `downsized` (2 MB).
  - Analytics pingbacks (onload/onclick/onsent, with a `random_id` customer id) are "highly recommended", not required.
- **Compliance gap:** we store an id and rebuild `i.giphy.com/media/<id>/giphy.mp4`. That is not the URL the API returned, and `giphy.mp4` is the *original* rendition, which can be several MB.
  - Storing the id is defensible: it isn't a media copy, and it's how GIPHY's own embeds work.
  - Rebuilding the URL may conflict with the "don't modify URLs" rule. We need to confirm with GIPHY during the production-key review.
  - We should switch boards to a smaller rendition. `i.giphy.com/<id>.mp4` and `/200w.mp4` patterns also exist. Check which ones GIPHY accepts.
- **Privacy:** each viewer fetches media from GIPHY directly, so GIPHY sees the IP and user agent. No referrer is sent (meta tag plus fetch option) and credentials are omitted. The search query text goes to GIPHY. Recommendation: **don't send pingbacks** (no tracking ids), and add one line to the privacy/FAQ copy: "GIFs load from GIPHY; GIPHY sees your IP address."

## Recommended UX

1. **Paste or drop a GIPHY link → GIF shape.** Accept these URLs:
   - `giphy.com/gifs/<slug>-<id>`
   - `giphy.com/embed/<id>`
   - `media*.giphy.com/media/[v1.<token>/]<id>/giphy.(gif|webp|mp4)`
   - `i.giphy.com/[media/]<id>[.gif|.webp|.mp4]`

   The parser extracts the id, checks it with `GifId`, and inserts at the cursor or viewport center. This works **without an API key**, so it's the fallback when search is off. Size defaults to 4:3 and corrects to the real ratio from `video.videoWidth/videoHeight` on `loadeddata`, with a one-time `update` from the inserting client only. Any other URL keeps today's behavior.
2. **Reduce motion:** when `prefs.reducedMotion` or `(prefers-reduced-motion: reduce)` is on, draw the first frame and stop.
   - Add a small ▶ badge on hover or selection, and a context-bar "Play"/"Pause" toggle that is per-session, not stored on the board.
   - Picker previews: in reduced-motion mode use GIPHY's still rendition (`fixed_width_still`). CSS `animation:none` does not stop an animated `<img>`.
3. **Already done:** pausing off screen. Keep it, and also pause everything when `document.hidden`. The rAF chain stops on its own, but the `setTimeout` at `editor.ts:1214` still fires.
4. **Empty state with no key:** add a line, "Paste a GIPHY link to add a GIF", to the disabled GIFs tab (`EmojiPicker.tsx:345`).
5. **Out of scope for R3: uploading .gif files.** See Storage.

## Tech notes

- **URL parser:** `parseGiphyUrl(text): string | null` in `packages/schema` next to `gifMediaUrl`, so web and MCP share it. It's pure, so it's easy to test. Hook it into `editor.ts` `onPaste` before `pasteLines` (around `:2483`), and into `App.tsx onDrop` for `text/uri-list` (around `:257`; `onDragOver :242` also needs to accept `text/uri-list`).
- **Reduced motion:** at `editor.ts:1183`, set `animate: !reducedMotion()`. Reuse the helper pattern from `ui/toolbarDrag.ts:30-32`: move it to `prefs/` and have both call sites import it.
  - `drawGif` with `animate:false` already skips `play()`. The first frame shows only after `loadeddata`; set `video.currentTime = 0` then.
  - Re-render when the pref or the media query changes.
  - Per-shape "play once" needs a transient `Set<gifId>` in `media.ts`.
- **Rendition:** add a `"mp4-small"` format, or switch the default, after checking which GIPHY URL patterns are allowed. Keep the stored data id-only, so no schema change.
- **Pausing on hidden tab:** add a `visibilitychange` listener in `media.ts` that pauses every video.
- **Animation alternatives rejected:**
  - ImageDecoder (WebCodecs): not available in Firefox stable for GIF everywhere, and it means decoding frames ourselves.
  - DOM `<img>` overlay: breaks z-order with canvas shapes, frosted glass and export.
  - Today's `<video>` plus `drawImage` approach is the right one.

## Storage

- A GIF record is about 150 bytes in Yjs (an id plus dims), so size has no effect on `MAX_RECORDS=20_000` (`packages/schema/src/index.ts:254`) or on the doc. Media is never in the doc.
- **Uploading your own .gif files does not fit the current model.**
  - A GIF is often 1-10 MB. Putting it in the Y.Doc as base64 would inflate every peer's IndexedDB copy, every WebRTC sync and every version-history snapshot. Board caps don't bound the shared doc (CLAUDE.md).
  - Static hosting has nowhere to put a blob.
  - Uploads need an `image` shape plus an asset store (content-addressed blobs in IndexedDB, shared over a WebRTC data channel or through the optional Hocuspocus/S3 self-host). That's a separate R4+ feature.
  - A tiny-GIF cap (e.g. 256 kB) could be an interim option but isn't recommended: it bloats the doc for little value.

## MCP parity

- Creating already works: `create_shapes` with `{type:'gif', props:{gifId, alt}}`.
- Add **URL acceptance**: in `create_shapes`, if `props.url` (or `gifUrl`) is given for a `gif`, run `parseGiphyUrl` and store only the id. Do this in `packages/mcp/src/board/api.ts`, plus the code-mode typings (`codemode/typings.ts:29`). Agents usually have links, not ids.
- Optional **`search_gifs` tool**: only registered when the server has a `GIPHY_API_KEY` env var, and it returns `{id,title,w,h}`. The MCP server is a client here, not a proxy, so the terms allow it, but it needs attribution text in the tool description.
- Tests:
  - `packages/mcp/test/store.test.ts`: URL → id, a bad host is rejected, no URL is ever stored.
  - A tool test that `search_gifs` is absent without a key.

## Tests to add

- `packages/schema`: `parseGiphyUrl` table test. Every pattern above passes. These are rejected: `evil.com/media/<id>/giphy.gif`, `giphy.com.evil.com/...`, `javascript:`, ids with `/` or `..`, http-only links if we choose to reject them, and over-long ids.
- `editor.test.ts`: pasting a GIPHY URL makes a `gif` shape (not a sticky), and pasting a non-GIPHY URL still makes a sticky.
- `media.test.ts`: `animate:false` never calls `play()`, and `visibilitychange` pauses every video.
- A test that the reduced-motion helper reads both the pref and `matchMedia`.
- The MCP tests listed above.

## Conflicts and overlap

- **Default styles:** `insertMedia` uses `baseShape()`. GIFs have no style props, so overlap is minimal. Just make sure default styles skip `gif`.
- **Toolbar customization:** the GIF entry lives under the `emoji` tool id. If a separate "GIF" toolbar item is wanted, it touches `toolbarLayout.ts:9` and the layout migration.
- **Version history:** GIF records are tiny, so no issue. Snapshots will show placeholders or live media from GIPHY; a GIF later deleted on GIPHY just shows "GIF".
- **Audience engagement (PR #56):** reactions may want GIF reactions. Reuse `EmojiPicker` tabs and `parseGiphyUrl`. Don't build a second GIPHY client.
- **R3 shortcuts reference and tutorial:** list "paste a GIPHY link", the picker shortcut, and the reduced-motion behavior.
- **Edge play-through animation (R3):** it shares the render loop with the GIF 15 fps timer. Both should go through one "needs animation frame" scheduler and both should respect reduced motion.

## Alternative reading: "embed generic iframes/links"

Embedding YouTube, Figma, Loom and the like would need a new `embed` shape. Its pieces:
- An allowlisted provider plus an id, the same pattern as GIFs, with no raw URLs.
- An HTML `<iframe sandbox>` overlay layer synced to the camera, because a canvas can't draw iframes.
- `frame-src` CSP entries per provider. It's `'none'` today, at `vite.config.ts:26`.
- Click-to-activate, plus a static thumbnail in exports.

That's a much bigger, separate feature with more privacy weight: third-party cookies and tracking on load. Ask Nick if he meant this.

## Open questions

1. Did Nick mean GIFs, generic embeds, or both?
2. Is the `GIPHY_API_KEY` repo variable set for lilboardz.com? If so, is it beta (100 calls/hr total) or production? If beta, should we apply for production (it needs a review)?
3. Is rebuilding `i.giphy.com` URLs from ids acceptable to GIPHY, and which small rendition URL may we use?
4. Should GIF uploads (an asset store) be planned for R4?
5. Add KLIPY as a second provider now that Tenor is gone, or stay GIPHY-only?

Sources: [GIPHY API docs](https://developers.giphy.com/docs/api/), [GIPHY production key / attribution](https://support.giphy.com/hc/en-us/articles/360035158592-What-conditions-does-my-app-project-need-to-meet-in-order-to-get-a-production-API-Key-), [Tenor API shutdown (9to5Google)](https://9to5google.com/2026/06/30/google-tenor-api-gif-updates/), [Adding GIFs on a Miro board](https://www.guideflow.com/tutorial/how-to-add-a-gif-to-a-miro-board), [KLIPY in Miro](https://klipy.com/blog/klipy-x-miro).
