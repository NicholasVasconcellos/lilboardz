# R3 research: Web embeds (YouTube, Figma, Loom, any URL)

Nick clarified that GIFs already exist (see `gif-embed.md` and plan 06). What he wants is **embedding websites as iframes**: YouTube, Figma, Loom and any URL. This replaces the BRIEF line "Generic iframe embeds are out of scope for R3" and needs a new plan number (suggest `12-web-embeds.md`).

## TL;DR

- Add one new shape, `embed`. The board stores a **validated provider source** (a provider name plus ids), never a raw URL, except for the generic `web` provider. The app builds the iframe `src` itself. This is the same rule `gifMediaUrl` follows (`packages/schema/src/index.ts:177-191`).
- **Load nothing until clicked.** On the canvas an embed is a drawn card: provider glyph, title and hostname. Clicking "Open" (or double-click, or Enter) mounts **one** live `<iframe>` in a DOM layer over that shape. Esc, the Done button or a click outside unmounts it. FigJam works this way: one active embed at a time, and the activity is personal to each user.
- Built-in providers get rewritten embed URLs:
  - YouTube, through `youtube-nocookie`
  - Vimeo
  - Loom
  - Figma (all kinds), through `embed.figma.com`
  - Google Docs, Sheets and Slides
  - CodePen
  - Spotify
- **Any other https URL** becomes a `web` embed. It shows as a link card by default, and "Show site here" tries a strictly sandboxed iframe. Many sites forbid framing (X-Frame-Options or `frame-ancestors`), and a static client **cannot detect** that. So the live view always keeps an "Open in new tab" button, and we show a hint: "Blank? This site blocks embedding."
- CSP needs `frame-src` opened, either to a list of provider hosts or to `https:` if generic URLs are in. Recommended: `https:`, with the safety enforced in code (see §3).
- **Gotcha:** the app sets `<meta name=referrer content=no-referrer>` (`vite.config.ts:39`). YouTube embeds fail with **Error 153** when no referrer is sent. YouTube iframes must set `referrerpolicy="strict-origin-when-cross-origin"`.
- **Gotcha:** keyboard events inside a cross-origin iframe never reach our document. Esc can't exit while the iframe has focus. We need a visible **Done** button, and must also exit on pointerdown outside the iframe or on window `blur` / focus loss.
- MCP: `create_shapes` takes `{type:'embed', props:{url}}`. It runs the same shared `parseEmbedUrl` and stores only the parsed source. It never fetches.

## 1. How Miro and FigJam do it (feature level)

- **FigJam:** paste a link, or use Toolbar > More > Links.
  - Figma decides the type. It makes an **interactive preview** when the site supports embeds, and otherwise a **static preview**: a bookmark card with title, description, URL, logo and image.
  - Interactive services include Figma, Loom, Vimeo, YouTube, Airtable, Coda, CodePen, Framer, Pitch, Spotify, Apple Music and Tidal.
  - **Click to activate.** Only one preview is active at a time. Activity is personal: playing a video isn't shared with others.
  - Interactive previews can be maximized to fill the window. Static cards can be vertical or horizontal. Both can be opened in a new tab or turned back into text.
  - Sites without embed support simply get the static card. ([Figma help](https://help.figma.com/hc/en-us/articles/4414079911575))
- **Miro:**
  - Paste a link, or use Upload > Upload via URL.
  - Video links (YouTube, Vimeo) become players, and web pages are added "with preview". Raw iframe code is also accepted. ([Miro help](https://help.miro.com/hc/articles/360017731233))
  - Embedded content is click-to-activate. This behavior is reported by users, for example boards showing a hand icon until clicked ([community](https://community.miro.com/ask-the-community-45/embedded-boards-show-hand-finger-icon-until-click-1227)).
- **tldraw** (prior art only; its packages are banned by CLAUDE.md):
  - Select on click. Double-click or Enter enters "editing", where the iframe gets pointer input. Esc or a click outside exits.
  - An unknown pasted URL becomes a **bookmark** shape.
  - Default sizes: YouTube 800×450, Vimeo 640×360 (then corrected to the real ratio), CodePen 520×400, Spotify 720×500, others 720×500.
  - SVG export draws embeds as blank placeholders.
  - Unknown iframes get a stricter sandbox: no same-origin, no forms, no popups.
  - ([tldraw embed shape](https://tldraw.dev/sdk-features/embed-shape), [definitions](https://tldraw.dev/reference/tldraw/DEFAULT_EMBED_DEFINITIONS))
- **Common pattern:** paste URL → card, click to activate, single active embed, open in new tab, and a fallback card for unsupported sites. Keep our look original: a frosted card in our theme, our own glyphs, no brand logos.

## 2. Embedding approaches

| Approach | Pros | Cons |
|---|---|---|
| **A. Provider allowlist + URL rewrite** (recommended core) | Pure and offline: a regex parses the pasted URL into ids and the app builds the embed URL. Store ids only. Each provider can get a tuned sandbox/`allow`. Tight CSP. | A code change per provider. Unknown sites aren't covered. |
| **B. oEmbed** | Gets the title, thumbnail and provider HTML. | Needs network at insert time (privacy: the URL goes to the provider) and **CORS**, which varies by provider. Spotify added CORS to `/oembed`, but playlists were still reported failing ([Spotify community](https://community.spotify.com/t5/Spotify-for-Developers/OEmbed-API-missing-CORS-headers/m-p/5264013)). Returns an **HTML string**, which we must never inject (CLAUDE.md: no innerHTML). Needs a `connect-src` entry per provider. A static site can't proxy. → **Not needed**; we rewrite URLs ourselves. |
| **C. Arbitrary URL in an iframe** | "Any URL" works when the site allows framing. | Most big sites send `X-Frame-Options`/`frame-ancestors` and render as an error page. **Undetectable cross-origin:** `load` fires even when blocked, `error` never fires, and `securitypolicyviolation` doesn't fire for the parent ([SO summary](https://kaweah.freedombox.rocks/kiwix/content/stackoverflow.com_en_all_2023-11/questions/44949085/is-there-any-event-fired-when-x-frame-options-content-security-policy-are-viol), [MDN XFO](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Frame-Options)). Needs `frame-src https:`. |

**Recommendation:** use A for known providers and C as an opt-in for everything else. A `web` embed is a **link card first**, and the live iframe comes only on "Show site here". The live view always has "Open in new tab" and a hint: "Nothing showing? This site doesn't allow embedding."
- **Favicon:** don't fetch one. Fetching would need an `img-src` wildcard and would contact the site on board load. Use a generic globe glyph plus the hostname as text.
- **Thumbnails:** the YouTube thumbnail `i.ytimg.com/vi/<id>/hqdefault.jpg` would contact Google for every viewer on board open. Default to no thumbnails. Revisit later behind a pref.

### Provider URL formats (parse → stored source → built `src`)

Verify each format in a browser during implementation. The ones marked ✔ are documented by the provider.
- **YouTube:**
  - Accept `youtube.com/watch?v=ID`, `youtu.be/ID`, `youtube.com/{shorts,embed,live}/ID`, and `m.`/`www.`/`music.` subdomains. Accept `t=`/`start=` as a start time.
  - ID is `^[A-Za-z0-9_-]{11}$`.
  - Build `https://www.youtube-nocookie.com/embed/ID?start=N&rel=0`. Shorts use 9:16.
  - The iframe needs a referrer, or it shows Error 153 ([Simon Willison TIL](https://til.simonwillison.net/youtube/fixing-153-embed), [UMich KB](https://teamdynamix.umich.edu/TDClient/30/Portal/KB/Article/14491/Fixing-YouTube-Player-Error-153-with-Referrer-Policy-Settings)). Set `referrerpolicy="strict-origin-when-cross-origin"` on the iframe. Per the HTML spec, the element attribute governs the request it makes, and the document policy applies only when the attribute is absent ([HTML spec](https://html.spec.whatwg.org/multipage/iframe-embed-object.html#dom-iframe-referrerpolicy)). Confirm in Chrome, Firefox and Safari, because the page has a no-referrer meta.
- **Vimeo:**
  - Accept `vimeo.com/ID[/HASH]` and `player.vimeo.com/video/ID?h=HASH`. Unlisted videos need the `h` hash ([Vimeo help](https://help.vimeo.com/hc/en-us/articles/12426285089681)).
  - ID is digits, up to 12. Hash is `[0-9a-f]{6,20}`.
  - Build `https://player.vimeo.com/video/ID?h=HASH&dnt=1`.
- **Loom ✔:**
  - Accept `loom.com/{share,embed}/ID`. ID is `[0-9a-f]{32}`.
  - Build `https://www.loom.com/embed/ID?hideEmbedTopBar=true`, plus `t=` for a start time ([Loom](https://support.atlassian.com/loom/docs/embed-your-video-into-a-webpage/)).
  - The video must be "anyone with the link".
- **Figma ✔:**
  - Accept `figma.com/{design,file,board,proto,slides,deck}/KEY[/name]?node-id=…`. `file` normalizes to `design`.
  - Build `https://embed.figma.com/{type}/KEY?node-id=…&embed-host=lilboardz`. `embed-host` is **required**. `theme`, `footer` and similar are optional ([Figma embeds](https://developers.figma.com/docs/embeds/embed-figma-file)).
  - KEY is `^[A-Za-z0-9]{10,128}$`. node-id is `^\d+[-:]\d+$`.
  - Private files need the viewer to be signed in to Figma.
  - Don't put the product name in schema code. Read it from config, or use a fixed neutral `embed-host`.
- **Google Docs/Sheets/Slides:**
  - Accept `docs.google.com/{document,spreadsheets,presentation}/d/ID/…` (ID `[A-Za-z0-9_-]{20,128}`) and published `…/d/e/2PACX-…`.
  - Build:
    - Docs: `…/document/d/ID/preview`
    - Sheets: `…/spreadsheets/d/ID/preview` (published: `/pubhtml?widget=true`)
    - Slides: `…/presentation/d/ID/embed?start=false&loop=false`
  - ([manual embed formats](https://lisd.helpjuice.com/google-drive/manually-creating-embed-codes-for-google-drive-files), [Google publish](https://support.google.com/docs/answer/183965))
  - The viewer needs access, or the doc must be published.
- **CodePen:**
  - Accept `codepen.io/USER/{pen,full,details}/SLUG`.
  - Build `https://codepen.io/USER/embed/SLUG?default-tab=result`.
  - USER is `[A-Za-z0-9_-]{1,64}`. SLUG is `[A-Za-z0-9]{3,16}`.
- **Spotify ✔:**
  - Accept `open.spotify.com/[intl-xx/]{track,album,playlist,episode,show,artist}/ID`. ID is base62, 22 characters.
  - Build `https://open.spotify.com/embed/{type}/ID` ([oEmbed ref shows the embed form](https://developer.spotify.com/documentation/embeds/reference/oembed)).
  - Heights: track 152 px compact, 352 px default.
- **Defer:**
  - **Google Maps:** the documented Maps Embed API needs an API key ([Google](https://developers.google.com/maps/documentation/embed/get-api-key)). The keyless `output=embed` form is undocumented. Treat maps as a `web` link card for now.
  - **SoundCloud** (`w.soundcloud.com/player/?url=`): stores a URL. Later.
  - **Excalidraw:** scene key in the hash. Later.
  - **X/Twitter:** needs their widget script. We can't run third-party scripts, so out.
  - **Our competitor's live-embed boards:** skip, to honor the "never use that name" rule. It would only be reachable as a `web` card.

## 3. Security

**Store sources, not URLs.** Proposed schema:
- `EmbedProps = {w,h,title(≤200), source: EmbedSource}`.
- `EmbedSource` is a zod discriminated union on `provider`, with strict regex fields per provider:
  - `{provider:'youtube', id, start?}`
  - `{provider:'figma', kind, key, node?}`
  - and so on for the other providers.
- `embedSrc(source)` and `embedOpenUrl(source)` build URLs **at render time**. Remote records pass `parseRecord` (CLAUDE.md), so a peer can't smuggle `javascript:`, our own origin or another host.
- The only URL-storing variant is `{provider:'web', url}`. The URL must pass `parseWebEmbedUrl` both at write and at render. That function:
  - allows `https:` only
  - rejects userinfo
  - rejects our own origin and `localhost`
  - rejects IP literals and `.local`/private suffixes
  - allows at most 2048 characters
  - keeps the fragment, because Figma and Excalidraw use it

**iframe attributes** (always set from code, never from board data):

| | sandbox | allow (Permissions Policy) | referrerpolicy |
|---|---|---|---|
| YouTube / Vimeo / Loom | `allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation` | `autoplay; encrypted-media; picture-in-picture; fullscreen` | `strict-origin-when-cross-origin` (YouTube needs it) |
| Figma / Google / CodePen | `allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms` | `fullscreen; clipboard-write` | `strict-origin-when-cross-origin` |
| Spotify | `allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox` | `autoplay; encrypted-media; clipboard-write` | `no-referrer` (try first) |
| `web` (any URL) | `allow-scripts allow-same-origin allow-forms allow-popups` | *(none: camera, mic, geolocation etc. stay denied)* | `no-referrer` |

**Rules for the sandbox and iframe attributes:**
- **Never** grant `allow-top-navigation*`, which would let a framed site redirect the board tab.
- Never grant `allow-modals` (spoofed alerts), `allow-downloads` or `allow-pointer-lock`.
- `allow-scripts` + `allow-same-origin` is only dangerous for **same-origin** content. It is the documented escape path, and the cause of Excalidraw's CVE-2024-32472 stored XSS via `srcdoc` ([GHSA](https://github.com/advisories/GHSA-m64q-4jqh-f72f), [Biome rule](https://biomejs.dev/linter/rules/no-unsafe-iframe-sandbox)). So:
  - never use `srcdoc`
  - never let an embed point at our own origin
  - cross-origin content keeps its own origin (it needs same-origin for its cookies and storage)
- Also set `loading="lazy"`, `title=` (a11y, from the stored title), and `allowfullscreen` where allowed.
- `credentialless` is **Chromium only**; Firefox and Safari don't support it ([caniuse](https://caniuse.com/mdn-html_elements_iframe_credentialless)). It would also break signed-in Figma and Google embeds. Set it only on `web` embeds, through `setAttribute`. It's harmless where unsupported.

**CSP (`vite.config.ts:27`, `frame-src 'none'` today):**
- *Option 1:* list the hosts: `https://www.youtube-nocookie.com https://player.vimeo.com https://www.loom.com https://embed.figma.com https://docs.google.com https://codepen.io https://open.spotify.com`. Tight, and it backstops parser bugs. No generic URLs.
- *Option 2:* `frame-src https:`. Allows `web` embeds. The parser and `parseRecord` become the only gate, so heavy table tests are needed.
- Either way, **keep `object-src 'none'`**. No `child-src` entry is needed, because `frame-src` takes precedence for frames.
- `frame-ancestors` (who can frame *us*) can't be set in a meta tag (noted at `vite.config.ts:13`). Self-hosters set it as a header.
- **Recommended:** Option 2, because Nick asked for any URL. Comment the reasoning in `vite.config.ts`. Add a build-time `VITE_EMBED_ANY_URL=false` switch that falls back to Option 1 for self-hosters who want it locked down.

**Abuse cases (board data is untrusted):**
- **Phishing:** a peer embeds a fake login page that looks like our UI. Mitigations:
  - the iframe always sits inside our chrome bar, which shows the **real hostname** (from `URL.hostname`, as text, never innerHTML)
  - the frame is never auto-activated
  - the frame is visibly framed with a border
- **Activation clickjacking:** a peer moves or resizes the shape, or swaps its source, while you're interacting. Mitigations:
  - deactivate when a *remote* change touches the active record's `source`
  - re-sync the position on any other change, as the text editor does (`editor.ts:646`)
  - never activate on a remote action
- **Tracking:** zero third-party requests until the user clicks. This matches the GIF privacy note: one line in FAQ/privacy copy saying "Opening an embed loads it from that site."
- **"Open in new tab":** run `embedOpenUrl` → `safeLinkHref` (`security/links.ts:5`) → `window.open(href,'_blank','noopener,noreferrer')`, following `Editor.openLink` (`editor.ts:1670-1674`).
- **MCP accepting URLs:** parse with the same shared `parseEmbedUrl` from `packages/schema`, store only the source, never fetch. `web` stays allowed unless the server's env disables it. Reject anything else with a clear error.

## 4. Rendering in our canvas app

**Existing DOM-overlay pattern (the text editor):**
- The stage (`ui/App.tsx:310`, `.ob-stage` in `app.css:43`) holds `sceneCanvas` and then `overlayCanvas` (`editor.ts:247-252`). The `TextEditor` `<textarea>` is appended after them (`editor.ts:258`, `textEditor.ts:60-79`).
- `TextEditor.sync()` (`textEditor.ts:336-352`) positions the textarea at the shape's native size with `transform: translate(screenX,screenY) rotate() scale(z)`. It uses `editor.pageToScreen` (`editor.ts:768`) and `transform-origin:0 0` (`app.css:47-50`).
- `sync()` is called on camera change (`setCamera`, `editor.ts:1079`) and on store change (`editor.ts:646`).
- The scene skips drawing the edited shape's text through `env.editingId` (`render.ts:22`).
- An `EmbedLayer` class (`engine/embedLayer.ts`) should copy this exactly:
  - one container div, appended after `overlayCanvas`
  - one `<iframe>` at most
  - the same `sync()` hook calls
  - size the iframe at page `w×h` and `scale(z)` it, so the content stays consistent with the card on canvas

**Behavior:**
- **Inactive (default):** no DOM at all. `render.ts` draws a card in the `drawShape` switch (next to `case "gif"`, `render.ts:609`): a rounded surface, provider glyph, title, hostname and a ▶/"Open" affordance. Z-order with other shapes stays correct, and frosted glass and export keep working.
- **Active:**
  - The iframe and its chrome bar (host · Open in new tab · Done) sit **above** both canvases, because they need pointer events.
  - Skip drawing that card in the scene through `env.activeEmbedId`, as with `editingId`.
  - Shapes overlapping an active embed are covered while it is active. This is acceptable: FigJam does the same while active.
- **Pointer events:**
  - Inactive embeds are plain canvas shapes: select, drag, resize, snap and so on all work unchanged.
  - While active, the iframe gets clicks and wheel. Pointerdown on the canvas outside it → deactivate (in `onPointerDown`, near `editor.ts:2190`).
  - While dragging or resizing, set `pointer-events:none` on the layer.
- **Activation:**
  - Double-click on an embed, in `onDoubleClick` (`editor.ts:264-276`), which today only starts text editing.
  - Enter on a single selected embed, in the `Enter` case (`editor.ts:2422`), which today calls `textEditor.start`.
  - The ▶ button on the card or in the context bar.
  - Locked embeds can still be activated. Read-only or audience viewers can too.
- **Exit:**
  - Esc (`editor.ts:2412`) works only while focus is in our document. Keys typed inside the cross-origin iframe never bubble out.
  - So also exit on: the Done button, a pointerdown outside, the shape being deselected or deleted, a remote change to its source, or the shape going fully off screen.
  - Optionally exit on window `blur` followed by refocus on the canvas.
  - After exiting, return focus to `overlayCanvas`.
- **Performance:** at most **1** live iframe, matching FigJam. Optional later: "Keep playing" pins up to 3 visible ones, and unmounts them off screen.
- **Geometry:**
  - Add `embed` to the box cases in `shapes.ts:92-99` and `tools.ts:251-258`.
  - Use `keepsAspect` for video providers only (`shapes.ts:179`).
  - `canRotate` → false, because rotated iframes are awkward to use (`shapes.ts:177`).
  - Minimum size about 160×90.
- **Export:**
  - PNG uses the same card through `drawShape` with `stillMedia` (`export.ts:56`).
  - SVG gets a `<rect>` plus `<text>` card and an `<a href>` built from `embedOpenUrl` → `safeLinkHref`, escaped with the existing `esc()`. Insert it next to `export.ts:228`.
  - Never an `<iframe>` or `foreignObject`.
- **Reduced motion:** never autoplay, so embeds get no extra motion. Use the motion helper from plan 04 only if the card has a hover animation.
- **Touch:** tap selects. The ▶ button activates. A two-finger pan over an active iframe goes to the iframe, so the Done button must be large (at least 44 px).

## 5. Repo integration points

- **Schema:** `packages/schema/src/index.ts`
  - New `EMBED_PROVIDERS`, `EmbedSource`, `EmbedProps`, `embedSrc`, `embedOpenUrl`, `parseEmbedUrl`, `parseWebEmbedUrl`. Probably in a new `src/embed.ts`, re-exported.
  - New union member after `:202`. Tests go in `index.test.ts`, next to the GIF tests (`:59-76`).
- **Paste:** `editor.ts:2476-2485` `onPaste`, which runs records → SVG → `pasteLines`.
  - Insert a URL dispatcher before `pasteLines`. It shares the slot with plan 06's `parseGiphyUrl` hook.
  - Order: GIPHY → embed providers → `web` card. Only for a single-line, whitespace-trimmed URL.
  - Pasting `<iframe src=…>` code: extract `src`, then run it through the same parser. Use `DOMParser` on a detached document, never innerHTML.
  - A non-URL paste is unchanged. `clipboard.ts:71` `readClipboardEvent` returns `text`, so no change is needed there.
- **Drop:** `ui/App.tsx:241-275`. Today it accepts only `PACK_DRAG_TYPE` and `Files`. Plan 06 adds `text/uri-list`; reuse that branch through the same dispatcher.
- **Insert:**
  - Add `insertEmbed(source, title, at?)` beside `insertMedia` (`editor.ts:1858-1880`). Size it about 480 screen px wide (`/camera.z`) with the provider's ratio, use `baseShape`, then `parseRecord`.
  - A toolbar or "Insert link" dialog with a URL field and an inline error for unsupported input. Add the toolbar entry to `prefs/toolbarLayout.ts`, which needs a layout migration (merged toolbar-customization work).
- **Render/hit:** `render.ts:609` card, `shapes.ts:92-99`, `tools.ts:251-258` resize, `StyleBar.tsx:61` (treat like frame/gif: no style props).
- **ContextBar:** `ui/contextbar/ContextBar.tsx:160-167` builds sections by type. Add an `EmbedSection` with:
  - Open/Done
  - Open in new tab
  - Edit link (re-parse)
  - Title
  - Size presets (16:9 / 4:3 / 9:16 / doc portrait)
  - "Convert to link text" (a sticky with the URL, like FigJam's "change back to text")
- **MCP:**
  - `schema.ts:57` `SHAPE_TYPES`, `:66-75` DEFAULTS (`embed: {w:640,h:360,title:''}`), `:78-79` PROPS, `parseProps` (`:119`).
  - Accept `props.url` for `embed` and convert it with `parseEmbedUrl`. Use the same rule as `isSafeLink` (`:157`), but https only.
  - `board/api.ts:271` `create`. `find` text (`:657`) should match the title and hostname.
  - `codemode/typings.ts:11,29`: add `embed {url:'https://…',title,w,h} // parsed into a provider source; raw URL kept only for generic web pages`.
  - Tests go in `packages/mcp/test/store.test.ts`.
- **Shapes that list `gif`** and need an `embed` case too (grep `"gif"`): `EmojiPicker.tsx` (no), `tools.ts`, `export.ts`, `StyleBar.tsx`, `render.ts`, `media.ts` (no), `shapes.ts`, `editor.ts`, MCP `api.ts`/`schema.ts`/`typings.ts`.
- **CSP:** `apps/web/vite.config.ts:27`.

**Overlap with other plans and threads:**
- **06 gif-embed:** same `onPaste` and `onDrop` slots → one shared `parseBoardUrl` dispatcher. Whichever plan lands first creates it. Its research "alternative reading" (`gif-embed.md` end) is superseded by this file.
- **01 shortcuts-reference:** register Enter (activate embed) and Esc (exit) in `keymap.ts`. Note the "Esc doesn't work inside an embed" caveat in the reference.
- **02 multi-select / 03 connect-or-group:** arrows can bind to an embed like any box shape. No special case.
- **04 theme-hover:** the card's hover effect should use the theme hover tokens. Default styles skip `embed` (no style props).
- **11 tutorial:** optional lesson "paste a YouTube link".
- **Version history:** records are tiny. Snapshots show cards. No issue.
- **Audience engagement (PR #56):** a presenter may want a "everyone opens this video" action. Activity stays personal for now.

## 6. Open questions (recommended default in **bold**)

1. Allow generic "any URL" iframes, or only known providers? → **Allow. Any URL starts as a link card; "Show site here" is opt-in; CSP `frame-src https:` with a build switch to lock it down.**
2. Use thumbnails or posters (they contact third parties on board open)? → **No. Draw our own provider card. Revisit a YouTube thumbnail pref later.**
3. How many live embeds at once? → **One, as in FigJam.** "Keep playing" pinning is a later feature.
4. Should opening an embed be shared with peers (follow mode, presenter)? → **No, it's personal.** Audience features can add a "present this embed" action later.
5. Use oEmbed for titles? → **No.** The user can type a title. The default title comes from the provider and type, e.g. "YouTube video" or "Figma board".
6. Which providers in v1? → **YouTube, Vimeo, Loom, Figma (design/board/proto/slides), Google Docs/Sheets/Slides, CodePen, Spotify, plus generic web.** Maps, SoundCloud and Excalidraw come later. X/Twitter is not possible without their script.
7. Let embeds rotate? → **No** (`canRotate` false). Video providers keep their aspect ratio. Others resize freely.
8. What does an unparseable URL paste become? → **A `web` link card if it's https. Otherwise keep today's sticky.** The context bar's "Convert to text" restores a sticky.
9. Should MCP accept `web` URLs? → **Yes, the same parser**, with an env flag `MCP_EMBED_ANY_URL` (default on) to match the web build switch.
10. What `embed-host` value goes to Figma? → **A neutral constant from `apps/web/src/config.ts`** (not hard-coded in the schema), passed into `embedSrc` as an option.

Sources: [FigJam link previews](https://help.figma.com/hc/en-us/articles/4414079911575), [Miro add content](https://help.miro.com/hc/articles/360017731233), [tldraw embed shape](https://tldraw.dev/sdk-features/embed-shape), [Figma embed file](https://developers.figma.com/docs/embeds/embed-figma-file), [Loom embed](https://support.atlassian.com/loom/docs/embed-your-video-into-a-webpage/), [Vimeo unlisted](https://help.vimeo.com/hc/en-us/articles/12426285089681), [Spotify oEmbed](https://developer.spotify.com/documentation/embeds/reference/oembed), [Spotify CORS thread](https://community.spotify.com/t5/Spotify-for-Developers/OEmbed-API-missing-CORS-headers/m-p/5264013), [YouTube Error 153](https://til.simonwillison.net/youtube/fixing-153-embed), [iframe referrerPolicy (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/HTMLIFrameElement/referrerPolicy), [credentialless support](https://caniuse.com/mdn-html_elements_iframe_credentialless), [Excalidraw CVE-2024-32472](https://github.com/advisories/GHSA-m64q-4jqh-f72f), [X-Frame-Options (MDN)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Frame-Options), [Maps Embed API key](https://developers.google.com/maps/documentation/embed/get-api-key), [Google Drive embed formats](https://lisd.helpjuice.com/google-drive/manually-creating-embed-codes-for-google-drive-files).
