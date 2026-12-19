# R3 plan 06: Web embeds (YouTube, Figma, Loom, any URL)

**Replaces `06-gif-embed.md`.** Nick clarified that GIFs already work and that "embed" meant websites in an iframe. The BRIEF line "Generic iframe embeds are out of scope for R3" is superseded. `06-gif-embed.md`, `research/gif-embed.md`, the BRIEF "Embed reading" line and the README row 06 should be removed or updated by whoever owns those files (this plan writes only this file).

Wave: W1 (parallel with 01-05). Research: `docs/plans/r3/research/web-embeds.md`. Code refs below were re-checked against the working tree on 2026-12-05.

## 1. Goal

Paste or drop a link on the board and get an embed card. Click Open and the site (video, Figma file, doc, any page) runs live inside the card, without leaving the board.

### Key decisions for Nick

- Links from YouTube, Vimeo, Loom, Figma and Google Docs/Sheets/Slides become a card with an Open button. Open plays it right on the board. Only one embed is open at a time, and opening is per person (others do not see your video playing).
- Any other https link also becomes a card (today it becomes a sticky note). "Show site here" tries to load it. Many sites refuse to be embedded and show blank; we cannot detect that, so the open embed always has "Open in new tab". "Turn into note" gives the old sticky back.
- Nothing is loaded from another site until you click Open. Cards show our own icon, a title and the site name: no thumbnails or page previews, because those would contact the site for every viewer when the board opens.
- To allow "any URL", the app's security policy now permits framing any https site. Embedded sites are boxed in: they cannot redirect the board tab or use camera, mic or location. Self-hosters get a switch to allow only the listed providers.
- Not in this round: a toolbar button or "insert link" dialog (paste and drop only), editing an embed's title or link in the app (delete and paste again), Spotify, CodePen, Maps and X posts, keeping several videos playing, and playback shared with others. The old plan's "paste a GIPHY link to get a GIF" is dropped; GIFs still come from the picker.

## 2. Scope

**In**
1. New `embed` shape. It stores a validated provider source (ids), never a raw URL, except the generic `web` provider.
2. Pure parser and URL builders in `packages/schema` (shared by web and MCP).
3. Card drawn on the canvas (also used by PNG export); SVG export as a linked card.
4. One live `<iframe>` at a time in a DOM layer over the active shape, with a small bar: site name, Open in new tab, Done.
5. Paste a URL (or `<iframe ...>` embed code) and drop a link -> embed card.
6. Context bar: Open / Close, Open in new tab, Turn into note.
7. CSP `frame-src` update, plus `VITE_EMBED_ANY_URL=false` lockdown switch.
8. MCP: create and update embeds by URL; find and summary include them.
9. Docs: privacy line, README line.

**Out (later)**
- Toolbar item / insert-link dialog (needs a `prefs/toolbarLayout.ts` layout migration). Edit link, rename title, size presets in the app.
- Providers: Spotify, CodePen, SoundCloud, Excalidraw, Google Maps (needs an API key), published Google `d/e/2PACX` links, Figma branch links. All of these still work as generic `web` cards. X/Twitter needs their script: never.
- Thumbnails, oEmbed titles, favicons (all contact third parties or need CORS).
- More than one live embed, "keep playing", presenter-synced playback.
- `credentialless` iframes, maximize-to-window.
- GIPHY link paste (old plan 06). A giphy.com link now becomes a `web` card like any other link.

## 3. UX spec

### 3.1 Creating an embed

- **Paste** (`Cmd/Ctrl+V`, canvas focused, not typing; existing guards in `onPaste`, `editor.ts:2476-2478`). After trimming, if the clipboard text is **one token with no whitespace** that parses as an embed URL, or is `<iframe ...>` code whose `src` parses, insert one embed card. Anything else keeps today's behavior (records, SVG, then one sticky per line). Two links on two lines stay stickies.
- **Drop** a link (from the address bar or a page) on the board: the first URL of `text/uri-list` (else `text/plain`) is parsed the same way; the card is centered on the drop point. If it does not parse, nothing happens. Drags that carry `Files` keep today's file handling untouched.
- **What parses:** known provider links (section 6, commit 1) and any other `https:` URL that passes the generic checks. `http:` links, links with a port, user:pass, IP addresses, `localhost`, `.local` / `.internal` names and single-label hosts are not embeds and stay stickies.
- **Placement and size:** viewport center (or the drop point), about 480 screen px wide at any zoom. Height follows the provider: 16:9 for video, 9:16 for YouTube Shorts, 4:3 for Figma and Google files and generic sites. A frame under the center becomes the parent (same as `insertMedia`).
- **Title:** set by us at insert: "YouTube video", "Vimeo video", "Loom video", "Figma design" / "Figma board" / "Figma prototype" / "Figma slides", "Google Doc" / "Google Sheet" / "Google Slides". Generic sites get the hostname without `www.`.
- After insert: tool = Select, card selected. One undo removes it. No toast.

### 3.2 The card (not open)

- A plain canvas shape: select, move, resize, lock, group, z-order, arrows bind to it, copy/paste and duplicate all work as for any box. It does not rotate. Video providers keep their aspect ratio on resize; the rest resize freely.
- Drawn: rounded surface with a 1 px border, a round play glyph in the middle (a globe glyph for generic sites), title in bold bottom-left, site name under it (`youtube.com`, `figma.com`, the real hostname for generic sites). Text is clipped with an ellipsis and hidden when the card is under 80 screen px wide. Original glyphs only: no provider logos.
- No DOM, no network. Board open with 500 embeds costs the same as 500 rectangles.

### 3.3 Opening (live iframe)

- Open with: double-click the card, `Enter` with exactly that card selected, or the context-bar button (`Open`, or `Show site here` for generic sites). Works on locked cards and for read-only viewers (nothing is written to the board).
- The iframe covers the card exactly, in screen pixels, and follows pan, zoom and remote moves. If the card is smaller than 320 x 180 screen px or partly off screen when opened, the camera first fits to the card (existing zoom-to-bounds path), then the iframe mounts.
- A bar sits just above the iframe (36 px tall, clamped inside the stage): site name as text, `Open in new tab`, `Done` (min 44 px hit size). For generic sites the bar also says `Blank? This site may not allow embedding.`
- Only one embed is open. Opening another closes the first.
- Closes on: `Done`; `Esc` while focus is on the bar or the board; pointer down anywhere on the canvas; the selection changing; the tool changing; the card being deleted; its `source` changing (local or remote); the card leaving the viewport completely. After closing, focus returns to the canvas and the card stays selected.
- Known limit: keys typed inside the iframe never reach our page, so `Esc` does nothing while the iframe has focus. `Done` and clicking the canvas always work. The wheel over an open embed scrolls the embed, not the board.
- Shapes that overlap an open embed are covered while it is open.
- With `VITE_EMBED_ANY_URL=false`: generic cards are still created, but have no `Show site here`; `Enter` opens the link in a new tab.
- Double-click opens built-in providers only. On a generic site card it just selects the card and says to press `Enter` or use the button: a peer could place a locked card over other shapes so a stray double-click loads their page.

### 3.4 Context bar (single embed selected)

- `Open` / `Show site here` (text button, pressed and labelled `Close embed` while open).
- `Open in new tab` (icon button). Goes through `safeLinkHref` and `window.open(..., "noopener,noreferrer")`.
- `Turn into note` (hidden when locked): replaces the card with a sticky holding the page URL at the same center, one undo step.
- The style bar shows nothing for embeds (like frames and GIFs).

### 3.5 Touch, keyboard, a11y, reduced motion

- Touch: tap selects; the context-bar button opens (double-tap also works for built-in providers; a generic site needs the button or `Enter`, so a stray double-click never loads a page). Two-finger gestures over an open embed go to the embed, hence the large `Done`.
- Keyboard: `Enter` opens, focus lands on `Done` (so `Esc` or `Enter` closes at once); `Tab` moves on into the iframe. No new shortcut keys.
- Screen readers: the iframe has `title` = card title; the bar is `role="toolbar"` with `aria-label="Embed"`; buttons have text labels.
- Reduced motion: embeds never autoplay and the card has no animation, so no motion helper is needed. The camera fit on open uses whatever the existing fit does.

### 3.6 Edge cases

- Private video, Figma or Google file: the provider shows its own sign-in or "no access" page inside the iframe. Not our error.
- Board at `MAX_RECORDS`: `store.put` refuses, as for any insert.
- A peer edits the source of the embed you have open: it closes, with toast `This embed was changed.` It never re-opens by itself, and nothing ever opens from a remote action.
- An `embed` record that fails `parseRecord` (bad id, bad host, `javascript:`) never reaches the store.
- A generic URL equal to the app's own origin: card is drawn, but opening is refused with toast `This link can't be embedded.`

## 4. Decisions on research open questions

1. **Any URL or providers only:** any https URL. Card first, live view only on an explicit click. CSP `frame-src https:`, build switch to lock down.
2. **Thumbnails:** none. Own card.
3. **Live embeds at once:** one.
4. **Shared activation:** no, personal.
5. **oEmbed:** no. Default titles from provider and kind.
6. **Providers in v1:** YouTube, Vimeo, Loom, Figma, Google Docs/Sheets/Slides, generic web. (Research also listed CodePen and Spotify; cut for a lean v1, each is a small follow-up in `embed.ts`.)
7. **Rotation:** no.
8. **Unparseable paste:** https -> `web` card; otherwise today's sticky. `Turn into note` reverses it.
9. **MCP and `web` URLs:** accepted, same parser, no env flag. A `web` card loads nothing until a person clicks, so the flag adds nothing.
10. **Figma `embed-host`:** `EMBED_HOST_ID` constant in `apps/web/src/config.ts`, passed to `embedSrc`. The schema default is the neutral `"whiteboard"`.
11. **iframe scaling:** the iframe is sized in screen pixels (crisp), not page size with `scale(z)`. Small cards are handled by the camera fit on open.
12. **`<iframe>` code paste:** supported, `src` read with `DOMParser` on a detached document (never `innerHTML`).

## 5. Dependencies and conflict handling

- **No owner-plan dependency.** No reduced-motion helper, no keymap entry required. If plan 01's `packages/schema/src/keymap.ts` exists when this runs, add reference rows "Enter: open selected embed" and "Esc: close embed (not while typing inside it)"; if not, send plan 01 that text.
- **`editor.ts` shared edit points:** `onPaste` (`:2476-2485`), `Enter` (`:2422-2429`), `Escape` (`:2412`), `onDoubleClick` (`:2264-2276`). Plans 01 (dispatcher), 02 and 09 may touch the key switch. Keep each edit to one added branch.
- **`App.tsx` drop (`:241-275`):** not touched by other R3 plans.
- **`ContextBar.tsx` (`:157-166`):** one added line; other plans add lines too (line-level conflicts only).
- **Plan 04 / default styles:** embeds have no style props; any default-style resolver in `baseShape()` must skip `embed`. Card hover effect: none in v1.
- **Plan 11 tutorial:** optional tip "paste a YouTube link".
- **Toolbar customization:** untouched (no toolbar item).
- **Version history:** records are small; snapshots show cards.
- **Audience engagement (PR #56):** "present this embed to everyone" is theirs to add later; activation stays local here.

## 6. Implementation steps (small commits, in order)

Run `npm run typecheck && npm test` after each commit. Adding a `ShapeType` breaks exhaustive switches; fix every one the typechecker reports (known: `shapes.ts:68,93,157`, `tools.ts:251`, `render.ts:477`, `export.ts:144`, `textEditor.ts:298`).

### Commit 1: schema - source, parser, builders

New file `packages/schema/src/embedHosts.ts` (no imports, so `vite.config.ts` can load it the way it loads `room.ts`):

```ts
/** Hosts the app may put in an iframe for built-in providers. Used by the CSP lockdown mode. */
export const EMBED_FRAME_HOSTS = ["www.youtube-nocookie.com", "player.vimeo.com", "www.loom.com", "embed.figma.com", "docs.google.com"] as const;
```

New file `packages/schema/src/embed.ts` (imports `zod` and `./embedHosts` only; not `./index`):

```ts
export const EMBED_PROVIDERS = ["youtube", "vimeo", "loom", "figma", "gdoc", "web"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];
export const EmbedSource = z.discriminatedUnion("provider", [ /* strict objects, below */ ]);
export type EmbedSource = z.infer<typeof EmbedSource>;
export interface EmbedRef { source: EmbedSource; title: string; w: number; h: number }  // w,h = natural size at zoom 1

/** Generic https page URL -> normalized href, or null. */
export function parseWebEmbedUrl(text: string): string | null
/** Page link or provider embed link -> source + default title and size. null = not embeddable. */
export function parseEmbedUrl(text: string): EmbedRef | null
/** iframe src for a source. Throws if the source fails EmbedSource. */
export function embedSrc(source: EmbedSource, opts?: { embedHost?: string }): string
/** Normal page URL (new tab, SVG export, "Turn into note", MCP summaries). */
export function embedOpenUrl(source: EmbedSource): string
/** Site name shown on the card and bar: "youtube.com", or the real hostname for web. */
export function embedSiteName(source: EmbedSource): string
export interface EmbedFrameAttrs { sandbox: string; allow: string; referrerPolicy: "no-referrer" | "strict-origin-when-cross-origin"; fullscreen: boolean }
export function embedFrameAttrs(provider: EmbedProvider): EmbedFrameAttrs
/** True for providers whose cards keep their aspect ratio. */
export const embedKeepsAspect = (p: EmbedProvider) => p === "youtube" || p === "vimeo" || p === "loom";
```

`EmbedSource` members (every object `.strict()`):

| provider | fields |
|---|---|
| `youtube` | `id` `/^[A-Za-z0-9_-]{11}$/`, `start?` int 0..86400 |
| `vimeo` | `id` `/^\d{1,12}$/`, `hash?` `/^[0-9a-f]{6,20}$/` |
| `loom` | `id` `/^[0-9a-f]{32}$/` |
| `figma` | `kind` `design\|board\|proto\|slides`, `key` `/^[A-Za-z0-9]{10,128}$/`, `node?` `/^\d+-\d+$/` |
| `gdoc` | `kind` `document\|spreadsheets\|presentation`, `id` `/^[A-Za-z0-9_-]{20,128}$/` |
| `web` | `url` string max 2048, `.refine((u) => parseWebEmbedUrl(u) === u)` |

`parseWebEmbedUrl` rules (use `new URL()`): trim; reject empty, over 2048 chars, any whitespace; `protocol === "https:"`; `username`, `password`, `port` empty; hostname lowercased must contain a dot, must not be an IPv4 literal (`/^\d+(\.\d+){3}$/`), must not start with `[`, must not be `localhost` or end with `.localhost`, `.local`, `.internal`. Return `url.href` (fragment kept).

`parseEmbedUrl` rules: same input gate, but `http:` is accepted for **provider** hosts only (we take ids and always build https). Match hostname against exact `Set`s, never `endsWith`. Path segments = `pathname.split("/").filter(Boolean)`.

| Provider | Accepts | Result |
|---|---|---|
| youtube | hosts `youtube.com`, `www.`, `m.`, `music.youtube.com`, `www.youtube-nocookie.com`: `watch?v=ID`, `shorts/ID`, `embed/ID`, `live/ID`; host `youtu.be`: `/ID`. `t` or `start` as plain seconds (`90` or `90s`; ignore other forms) | `{id,start?}`, "YouTube video", 640x360 (shorts 270x480) |
| vimeo | `vimeo.com/ID[/HASH]`, `player.vimeo.com/video/ID[?h=HASH]` | `{id,hash?}`, "Vimeo video", 640x360 |
| loom | `loom.com` / `www.loom.com` `share/ID` or `embed/ID` | `{id}`, "Loom video", 640x360 |
| figma | `figma.com` / `www.figma.com` / `embed.figma.com` `{design,file,board,proto,slides,deck}/KEY[/...]`, `node-id` query (`1:2` or `1-2`, stored as `1-2`). `file` -> `design`, `deck` -> `slides` | `{kind,key,node?}`, "Figma design" etc., 800x600 |
| gdoc | `docs.google.com/{document,spreadsheets,presentation}/d/ID[/...]` (not `d/e/...`) | `{kind,id}`, "Google Doc" etc., 800x600 |
| web | anything else where `parseWebEmbedUrl` succeeds | `{url}`, hostname minus `www.`, 640x480 |

A provider host with a path we do not understand (a YouTube channel page, `figma.com/files`) falls through to `web`. Final gate: `EmbedSource.safeParse(source).success`, else null.

`embedSrc`:
- youtube: `https://www.youtube-nocookie.com/embed/ID?rel=0` (+ `&start=N`)
- vimeo: `https://player.vimeo.com/video/ID?dnt=1` (+ `&h=HASH`)
- loom: `https://www.loom.com/embed/ID?hideEmbedTopBar=true`
- figma: `https://embed.figma.com/{kind}/KEY?embed-host=<opts.embedHost ?? "whiteboard">` (+ `&node-id=N`); `embedHost` must match `/^[a-z0-9-]{1,40}$/` or the default is used
- gdoc: `https://docs.google.com/{kind}/d/ID/preview`, presentation: `.../embed?start=false&loop=false`
- web: the stored `url`

`embedOpenUrl`: `https://www.youtube.com/watch?v=ID[&t=Ns]`, `https://vimeo.com/ID[/HASH]`, `https://www.loom.com/share/ID`, `https://www.figma.com/{kind}/KEY[?node-id=N]`, `https://docs.google.com/{kind}/d/ID/edit`, or the `web` url.

`embedFrameAttrs` (constants; never from board data). No provider ever gets `allow-top-navigation*`, `allow-modals`, `allow-downloads` or `allow-pointer-lock`.

| provider | sandbox | allow | referrerPolicy | fullscreen |
|---|---|---|---|---|
| youtube, vimeo, loom | `allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation` | `autoplay; encrypted-media; picture-in-picture; fullscreen` | `strict-origin-when-cross-origin` (YouTube shows Error 153 without a referrer; the page meta at `vite.config.ts:39` is `no-referrer`) | true |
| figma, gdoc | `allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms` | `fullscreen; clipboard-write` | `strict-origin-when-cross-origin` | true |
| web | `allow-scripts allow-same-origin allow-popups` (no `allow-forms`, #194) | `` (empty) | `no-referrer` | false |

`packages/schema/src/index.ts`: after `gifMediaUrl` (`:187-190`) add `export * from "./embed"; export * from "./embedHosts";` and

```ts
/** Web embed. `source` is validated ids (or a checked https URL for `web`); the app builds the iframe URL itself. */
export const EmbedProps = z.object({ w: dim, h: dim, title: z.string().max(200), source: EmbedSource });
```

and add `z.object({ ...base, type: z.literal("embed"), props: EmbedProps })` to the `ShapeRecord` union (`:192-202`).

### Commit 2: CSP and config

`apps/web/vite.config.ts`: `import { EMBED_FRAME_HOSTS } from "../../packages/schema/src/embedHosts";` and replace `"frame-src 'none'"` (`:27`) with:

```ts
// Web embeds (src/app/engine/embedLayer.ts). Any https site may be framed, because users can embed any URL;
// the gates are parseRecord (EmbedSource) and the iframe sandbox. VITE_EMBED_ANY_URL=false allows only built-in providers.
`frame-src ${process.env.VITE_EMBED_ANY_URL === "false" ? EMBED_FRAME_HOSTS.map((h) => `https://${h}`).join(" ") : "https:"}`,
```

Keep `object-src 'none'`. No `img-src`, `connect-src` or `media-src` change (nothing is fetched).

`apps/web/src/config.ts`: add

```ts
/** Sent to Figma as `embed-host` (their embed API requires an id for the embedding site). */
export const EMBED_HOST_ID = "lilboardz";
/** false = only built-in providers open live; other links open in a new tab. Must match the CSP switch in vite.config.ts. */
export const EMBED_ANY_URL = import.meta.env.VITE_EMBED_ANY_URL !== "false";
```

### Commit 3: geometry, card drawing, export

- `engine/shapes.ts`: add `case "embed":` to the box group (`:94-98`); rotation line (`:92`) and `canRotate` (`:177`) treat `embed` like `frame`; `keepsAspect` (`:179`) becomes `s.type === "emoji" || s.type === "gif" || (s.type === "embed" && embedKeepsAspect(s.props.source.provider))`.
- `engine/tools.ts` `placePatch` (`:251-258`): add `case "embed":` to the `{x, y, props: {w, h}}` group.
- New `engine/embedCard.ts`:
  ```ts
  /** Draws the resting card for an embed. Text is board data: canvas fillText only. */
  export function drawEmbedCard(ctx: CanvasRenderingContext2D, s: ShapeOf<"embed">, zoom: number): void
  ```
  Rounded rect (radius `min(12, w/8, h/8)`), fill and border from the same constants the frame case uses (`FRAME_BG`, `FRAME_BORDER`, `render.ts:617-620`; export them or pass them in), 1/zoom border. Centered glyph: circle of radius `min(w,h) * 0.14` with a play triangle, or a globe (circle + ellipse + line) for `web`. Bottom-left, padding 12 page px: title (bold, 14 page px) and `embedSiteName` (12 page px, 70% alpha), each fitted with a local `ellipsize(ctx, text, maxW)` using `measureText`. Skip all text when `w * zoom < 80`. Check contrast in a dark theme; switch to theme ink tokens if `FRAME_LABEL` is not readable.
- `engine/render.ts` (`:609-611`): `case "embed": drawEmbedCard(ctx, s, z); break;`
- `engine/export.ts` SVG (`:228`, next to `gif`): `<a href="…"><rect …/><text …>title</text><text …>site</text></a>`, with `href = safeLinkHref(embedOpenUrl(source))` (omit the `<a>` when null) and every string through `esc()` (`:67`). Never `<iframe>` or `foreignObject`. PNG export needs no change (it calls `drawShape`).
- `ui/StyleBar.tsx:61`: add `|| t === "embed"` to `onlyFrames`.

### Commit 4: EmbedLayer (the one live iframe)

New `engine/embedLayer.ts`, modelled on `TextEditor` (`textEditor.ts:60-79` constructor, `:336-352` sync):

```ts
export class EmbedLayer {
  activeId: string | null = null;
  constructor(private editor: Editor, container: HTMLElement)   // builds hidden DOM once, appends after the canvases
  /** Mount the iframe for this embed. Returns false if it can't be embedded here. */
  start(id: string): boolean
  stop(opts?: { focus?: boolean }): void    // removes the iframe element, hides the bar, focuses the canvas unless focus === false
  sync(): void                              // reposition; stop() if the shape is gone, its source changed, or it is fully off screen
  destroy(): void
}
```

- DOM (built with `createElement`, text via `textContent`): `div.ob-embed` > `div.ob-embed-bar[role=toolbar][aria-label=Embed]` (`span.ob-embed-host`, optional `span.ob-embed-hint`, `button` "Open in new tab", `button` "Done") + `div.ob-embed-frame` (holds the iframe). Hidden (`display:none`) when idle.
- `start(id)`: shape must be an `embed`. `src = embedSrc(source, { embedHost: EMBED_HOST_ID })`. Refuse (return false) when `new URL(src).origin === location.origin`, or when provider is `web` and `!EMBED_ANY_URL`. `stop({focus:false})` any current one. Create a **new** `<iframe>` each time and set, before `src`: `sandbox`, `allow`, `referrerPolicy`, `allowFullscreen` (from `embedFrameAttrs`), `loading = "eager"`, `title = props.title || "Embedded page"`. Then `src`. Never `srcdoc`. Remember `JSON.stringify(source)` as `activeSource`. Fill host text with `embedSiteName`, show the hint for `web`. `sync()`, then focus `Done`.
- `sync()`: if `!activeId` return. Shape missing, not an embed, or `JSON.stringify(source) !== activeSource` -> `stop()`. Screen box from `editor.pageToScreen({x, y})` and `w * z`, `h * z`; if it does not intersect the stage rect -> `stop()`. Else `div.ob-embed` gets `transform: translate(Xpx, Ypx)`, frame gets `width`/`height` in px; the bar is placed at `top: -40px`, pushed down to stay inside the stage when the card touches the top.
- Listeners: `Done` click -> `stop()`; "Open in new tab" -> `editor.openEmbedInTab(activeId)`; `keydown` on `div.ob-embed`: `Escape` -> `stop()`, and `stopPropagation()` for every key so board shortcuts do not fire from the bar.
- `stop()` removes the iframe node (this is what ends playback), clears state, calls `editor.requestRender()` and the UI notify.
- `ui/app.css` after `.ob-text-editor` (`:47-50`): `.ob-embed { position:absolute; left:0; top:0; }`, `.ob-embed-frame { background:#fff; border:1px solid …; border-radius:8px; overflow:hidden; }`, `.ob-embed-frame iframe { width:100%; height:100%; border:0; display:block; }`, `.ob-embed-bar` as a small solid island (reuse `ob-island` look), buttons min 44 px tall on coarse pointers.

### Commit 5: editor wiring

`engine/editor.ts`:

1. Field `readonly embeds: EmbedLayer;` created right after `this.textEditor` (`:258`); `this.embeds.destroy()` in `destroy()` next to `textEditor.destroy()`.
2. Public methods, after `insertMedia` (`:1858-1893`) and `openLink` (`:1670-1674`):
   ```ts
   insertEmbed(ref: EmbedRef, at?: Vec): ShapeRecord | null
   activateEmbed(id: string): void     // camera fit if small/off screen, then embeds.start; on false: web + !EMBED_ANY_URL -> openEmbedInTab, else toast "This link can't be embedded."
   closeEmbed(): void
   get activeEmbedId(): string | null
   openEmbedInTab(id: string): void    // safeLinkHref(embedOpenUrl(source)) -> window.open(href, "_blank", "noopener,noreferrer"); toast on null
   embedToNote(id: string): void       // one undo step: createSticky at the card center with text = embedOpenUrl(source), delete the embed, select the note
   ```
   `insertEmbed`: `c = at ?? boxCenter(this.viewport)`; `w = round(clamp(480 / camera.z, 160, 4000))`, `h = max(1, round(w * ref.h / ref.w))`; record `{...this.baseShape(c.x - w/2, c.y - h/2), type: "embed", props: { w, h, title: ref.title.slice(0, 200), source: ref.source }}`; then exactly the tail of `insertMedia` (`parseRecord`, `frameAt`, `store.put`, `setTool("select")`, `setSelection`). `embedToNote` uses `store.beginStep()` the way `onDoubleClick` does (`:2272`).
3. Sync hooks: call `this.embeds.sync()` beside both `textEditor.sync()` calls: `setCamera` (`:1079`) and `onStoreChange` (`:643-647`; there: `if (this.embeds.activeId && touched.has(this.embeds.activeId))`, and when the layer stopped because of a non-local change, `toast("This embed was changed.")`).
4. Close hooks: `onPointerDown` (`:2139`, next to `textEditor.stop()`): `if (this.embeds.activeId) this.embeds.stop({ focus: false });`. `setSelection` (`:1480`): close when the new selection is not exactly the active id. `setTool` (`:1496`): close.
5. `onDoubleClick` (`:2266`): before the text branch, `if (hit.type === "embed") { this.setSelection([hit.id]); this.activateEmbed(hit.id); return; }`.
6. `Enter` (`:2422-2429`): if the single selected shape is an `embed`, `activateEmbed(only)` instead of `textEditor.start`.
7. `Escape` (`:2412`): first branch `if (this.embeds.activeId) this.closeEmbed();`.
8. `onPaste` (`:2482-2484`): between the SVG branch and `pasteLines`:
   ```ts
   const ref = embedRefFromText(res.text);
   if (ref) return void this.insertEmbed(ref);
   ```

`engine/clipboard.ts`: new export

```ts
/** A lone URL, or <iframe> embed code, -> embed. null for anything else (paste then makes stickies as before). */
export function embedRefFromText(text: string): EmbedRef | null
```

Trim. If it matches `/^<iframe[\s>]/i` and is at most 4096 chars: `new DOMParser().parseFromString(t, "text/html").querySelector("iframe")?.getAttribute("src")`, prefix `https:` when it starts with `//`, and continue with that string. Reject if empty or it contains whitespace. Return `parseEmbedUrl(candidate)`.

### Commit 6: drop

`ui/App.tsx`:
- `onDragOver` (`:241-247`): also accept `types.includes("text/uri-list")`.
- `onDrop`, after the `PACK_DRAG_TYPE` branch and before the `Files` check (`:257`):
  ```ts
  if (!e.dataTransfer.types.includes("Files")) {
    const list = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    const first = list.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
    const ref = first ? embedRefFromText(first) : null;
    if (ref) { e.preventDefault(); editor.insertEmbed(ref, at); }
    return;
  }
  ```
- Update the doc comment above `onDragOver` to mention links.

### Commit 7: context bar

- `ui/contextbar/icons.tsx`: add `play: <path d="M8 5.5v13l11-6.5z" />` (the `external` and `convert` glyphs exist).
- New `ui/contextbar/sections/EmbedSection.tsx`:
  ```tsx
  export function EmbedSection({ editor, sel }: SectionProps) {
    const [s] = editor.selectedShapes();
    if (!s || s.type !== "embed") return null;
    const open = editor.activeEmbedId === s.id;
    const web = s.props.source.provider === "web";
    return (
      <BarGroup label="Embed">
        {(!web || EMBED_ANY_URL) && (
          <BarButton wide pressed={open} label={open ? "Close embed" : web ? "Show site here" : "Open"} onClick={() => (open ? editor.closeEmbed() : editor.activateEmbed(s.id))}>
            <CbIcon name="play" />
          </BarButton>
        )}
        <BarButton label="Open in new tab" onClick={() => editor.openEmbedInTab(s.id)}><CbIcon name="external" /></BarButton>
        {!sel.locked && <BarButton label="Turn into note" onClick={() => editor.embedToNote(s.id)}><CbIcon name="convert" /></BarButton>}
      </BarGroup>
    );
  }
  ```
  Check how `BarButton` renders its label when `wide` (`parts.tsx:42-56`) and follow the existing wide buttons.
- `ContextBar.tsx` before `CommonSection` (`:166`): `if (sel.types.length === 1 && sel.types[0] === "embed" && editor.selectedShapes().length === 1) sections.push(<EmbedSection key="embed" editor={editor} sel={sel} />);` Do not use `has()` here: it is false for locked selections, and Open must still show.

### Commit 8: MCP

`packages/mcp/src/schema.ts`:
- `SHAPE_TYPES` (`:57`): add `'embed'`. `DEFAULTS` (`:66-76`): `embed: { w: 640, h: 360, title: '' }`. `PROPS` (`:78-81`): `embed: S.EmbedProps`.
- New helper next to `cleanIconSvg` (`:84-91`):
  ```ts
  /** Embeds: callers pass props.url; it is parsed into a provider source. The raw URL is kept only for generic web pages. */
  function embedFromUrl(props: Record<string, unknown>, given: Record<string, unknown>, create: boolean): void
  ```
  If `props.url === undefined` return. If `props.source !== undefined` throw (`path: ['url']`, `'pass url or source, not both'`). `ref = typeof props.url === 'string' ? S.parseEmbedUrl(props.url) : null`; null -> throw `z.ZodError` (`path: ['url']`, `'url must be an https page link (YouTube, Vimeo, Loom, Figma, Google Docs or any public https URL)'`). Set `props.source = ref.source`; `if (given.title === undefined) props.title = ref.title`; when `create`: `if (given.w === undefined) props.w = ref.w; if (given.h === undefined) props.h = ref.h`. `delete props.url`.
- Call it in `parseProps` (`:119-133`) before `.strict().parse`: `if (type === 'embed') embedFromUrl(raw, given, true);` and in `parsePartialProps` (`:137`) beside `cleanIconSvg`: `if (type === 'embed') embedFromUrl(raw, raw_input_copy, false);` (take the "given" snapshot before mutation). A create with neither `url` nor `source` fails the strict schema (source required): good.
- `EmbedProps` stays strict, so `url` can never be stored at the top level. The server never fetches the URL.

`packages/mcp/src/board/api.ts` `summarize` (`:650-670`), after the gif line (`:657`): for `embed`, `o.text = [p.title, S.embedSiteName(source)].filter(Boolean).join(' · ')` and `o.link = S.embedOpenUrl(source)`. Confirm `searchText` (used at `:138`) reads the same text; if it builds its own, add title and site name there.

`packages/mcp/src/codemode/typings.ts`: add `'embed'` to `Type` (`:11`) and, after the gif line (`:29`):
`//  embed  {url:'https://…' (YouTube/Vimeo/Loom/Figma/Google Docs link, or any https page),title,w,h} // url is parsed into a provider source; people click the card to load it. Only https; no IPs or localhost.`

`packages/mcp/src/tools.ts:314`: the type list comes from `SHAPE_TYPES`; append ` Embeds: pass props.url (video, Figma, doc or any https link).`

No new tool and no `BoardApi` method: `create` and `update` route through `parseProps` / `parsePartialProps` (`board/store.ts:204`, `:238`).

### Commit 9: docs

- `docs/legal/PRIVACY.md`, "Outside services we use" (`:17-21`): `- **Embedded sites.** A board can hold embeds (videos, Figma files, documents, web pages). Nothing is loaded from those sites until you click Open on an embed. Then your browser loads it straight from that site, which sees your IP address and may set its own cookies.`
- `README.md` feature list: one line on web embeds and `VITE_EMBED_ANY_URL`.
- `CLAUDE.md` is not edited here; propose in the PR adding: "Embeds: iframe `src` only from `embedSrc()`; attributes only from `embedFrameAttrs()`; never `srcdoc`."

## 7. Schema / data changes

- New shape type `embed` with `EmbedProps = { w, h, title, source }`. Additive: no migration, no `SCHEMA_VERSION` bump (same as when `gif` was added; confirm in `engine/file.ts`).
- Back-compat: a client on an older build fails `parseRecord` for `embed` records and leaves them out of its store; they stay in the Y.Doc and appear after a reload onto the new build.
- Invariant: board data never supplies an iframe `src` or iframe attributes. Providers store ids; `web` stores a URL that must pass `parseWebEmbedUrl` at write (zod refine) and again when `embedSrc` runs.
- Open/closed state is in memory only: not in the Y.Doc, not in prefs.
- New pure exports in `packages/schema`: `EmbedSource`, `EmbedProps`, `EmbedRef`, `parseEmbedUrl`, `parseWebEmbedUrl`, `embedSrc`, `embedOpenUrl`, `embedSiteName`, `embedFrameAttrs`, `embedKeepsAspect`, `EMBED_PROVIDERS`, `EMBED_FRAME_HOSTS`.

## 8. MCP parity

| Web feature | MCP |
|---|---|
| Paste/drop link -> embed card | `create_shapes` / code-mode `board.create` with `{type:'embed', props:{url}}` (title, w, h optional) |
| (no web UI in v1) change link or title | `update_shapes` / `board.update` with `props.url` and/or `props.title` |
| Card title and site | `find` text and summaries include title and site; `link` gives the page URL |
| Move, resize, lock, delete, bind arrows | Existing generic tools, unchanged |
| Open / close live view, Open in new tab | N/A: per-viewer display state, not board data |
| Turn into note | N/A: an agent deletes the embed and creates a sticky |

## 9. Tests (named cases)

`packages/schema/src/embed.test.ts` (new):
- `youtube links` table: watch, youtu.be, shorts (270x480), embed, live, `m.` and `music.` hosts, nocookie embed, `t=90`, `t=90s`, `start=90` -> same id, start 90
- `vimeo links` (plain, unlisted with hash, player URL with `h`), `loom links` (share, embed)
- `figma links` (design, `file` -> design, board, proto, slides, `deck` -> slides, `node-id=1:2` and `1-2` -> `1-2`, embed.figma.com)
- `google links` (document, spreadsheets, presentation; `d/e/2PACX…` falls to web)
- `unknown https link becomes a web source with the hostname as title`
- `provider host with an unknown path becomes a web source`
- `http is accepted for providers and rejected for web`
- `rejects` table: `javascript:`, `data:`, `ftp:`, userinfo (`https://youtube.com@evil.com/watch?v=…`), port, `https://localhost/x`, `https://app.local/`, `https://10.0.0.1/`, `https://[::1]/`, `https://intranet/`, text around a link, over-long input, empty
- `lookalike hosts are web, never the provider` (`youtube.com.evil.com`, `evilyoutube.com`, `figma.com.evil.io`)
- `embedSrc builds only allowed hosts`: for every accepted provider case, `new URL(embedSrc(source)).hostname` is in `EMBED_FRAME_HOSTS` and protocol is https
- `embedSrc throws for a tampered source` (bad id, web url with `javascript:`)
- `figma embedSrc carries embed-host and ignores a bad embedHost option`
- `embedOpenUrl round-trips through parseEmbedUrl to the same source`
- `no provider sandbox allows top navigation, modals or downloads`; `web gets no permissions and no referrer`

`packages/schema/src/index.test.ts`, next to the gif case (`:70-76`):
- `embed record parses with a provider source`
- `embed record with extra source keys, a wrong id or a javascript: web url is rejected`

`apps/web/src/app/engine/clipboard.test.ts`:
- `embedRefFromText: a lone provider link`, `a lone https link -> web`, `iframe code -> its src`, `protocol-relative iframe src`, `null for two links`, `null for a link with other text`, `null for plain text`, `null for iframe code without src`

`apps/web/src/app/engine/embedLayer.test.ts` (new, jsdom, `mk()` pattern from `editor.test.ts:31`):
- `start mounts one iframe whose src, sandbox, allow and referrerPolicy come from the schema helpers`
- `starting a second embed leaves exactly one iframe`
- `stop removes the iframe and returns focus to the canvas`
- `refuses a web url on the app's own origin`
- `the bar shows the hostname as text` (set title/host containing `<b>`; assert no element is created)
- `sync follows the camera`
- `closes when the shape is deleted` and `closes when its source changes`

`apps/web/src/app/engine/editor.test.ts` - `describe("web embeds")`:
- `insertEmbed makes an embed shape at the viewport center, selected, tool = select`
- `insertEmbed at a point centers it there and keeps the provider ratio`
- `pasting a YouTube link makes an embed, not a sticky`
- `pasting two links still makes stickies`
- `one undo removes a pasted embed`
- `double-click and Enter open the embed; Escape closes it`
- `pointer down on the canvas closes the open embed`
- `changing the selection closes the open embed`
- `a remote source change closes the embed and never reopens it`
- `embedToNote swaps the card for a sticky with the page URL in one undo step`
- `openEmbedInTab opens the page URL with noopener` (spy on `window.open`)
- `video embeds keep their aspect on resize; web embeds do not` (`keepsAspect`), `embeds cannot rotate`

`apps/web/src/app/engine/export.test.ts`: `SVG export of an embed is a linked card with escaped text and no iframe`.

`apps/web/src/app/engine/render.test.ts`: `drawShape draws an embed card without loading anything` (no `iframe` in the document, no throw at tiny sizes).

`packages/mcp/test/store.test.ts` - `it('embed shapes from a URL')`:
- `create with props.url stores a provider source and default title and size, and no url key` (YouTube: raw props JSON has no `"url"`)
- `a generic https url is stored as a web source`
- `explicit title, w and h win`
- `http, localhost, IP and javascript: urls are rejected with a clear message`
- `url and source together are rejected; neither is rejected`
- `update with props.url swaps the source and resets the title unless one is passed`
- `find by title or site name returns the embed with its link`
- `url on a non-embed type is still rejected`

`packages/mcp/test/script.test.ts`: `board.create({type:'embed',props:{url}}) works in a script`. `packages/mcp/test/shapes.test.ts` (typings case, `:43`): `typings list the embed type`.

## 10. Acceptance criteria

- [ ] Pasting a YouTube, Vimeo, Loom, Figma or Google Docs link creates one selected card with the right title, site name and ratio. The record holds ids, no URL.
- [ ] Pasting any other single https link creates a `web` card; `Turn into note` gives a sticky with the URL. Multi-line and non-URL pastes behave exactly as before.
- [ ] Pasting YouTube's `<iframe …>` embed code creates the same card as pasting the watch link.
- [ ] Dropping a link from the address bar creates a card at the drop point. File drops behave as before.
- [ ] Opening a board with embeds makes no request to any embed site (check the Network tab).
- [ ] Double-click, Enter and the Open button each mount exactly one iframe over the card; it follows pan and zoom. YouTube plays (no Error 153) in Chrome, Firefox and Safari **in a production build** (`npm run build && npm run preview`, so the CSP and referrer meta are active). A Figma file, a Loom video and a Google Doc load.
- [ ] Done, Esc (focus outside the iframe), a canvas click, a selection change and deleting the card each close it and stop playback.
- [ ] A site that blocks framing shows blank with the hint, and Open in new tab works.
- [ ] No iframe ever has `srcdoc`, `allow-top-navigation`, `allow-modals` or `allow-downloads`; `web` iframes have an empty `allow`.
- [ ] Built CSP has `frame-src https:`; with `VITE_EMBED_ANY_URL=false` it lists only the five provider hosts and generic cards open in a new tab.
- [ ] PNG and SVG export show cards; the SVG has no iframe.
- [ ] MCP: `create_shapes` with `{type:'embed', props:{url}}` works for provider and generic links; bad URLs fail with a clear message; `find` returns the embed with text and link. Typings and tool description mention it.
- [ ] `docs/legal/PRIVACY.md` has the embedded-sites line.
- [ ] No `innerHTML`, no new dependencies, no inline script, "miro" appears nowhere new, product name only in `config.ts`.
- [ ] All named tests in section 9 exist and pass.
- [ ] `npm run typecheck && npm test && npm run build` passes.

## 11. Risks

- **`frame-src https:` widens the CSP.** The only gates left are `EmbedSource` (through `parseRecord`) and the sandbox. Mitigations: heavy table tests, `src` built only by `embedSrc`, own-origin refusal, no `srcdoc`, lockdown switch. `allow-scripts allow-same-origin` is safe only because content is always cross-origin; the own-origin check is what protects that, so it has a test. A framed page can still navigate or redirect to our origin (`www.` -> apex, `github.io` -> custom domain), so the app also refuses to start when an ancestor frame is our own origin (`apps/web/src/security/framing.ts`).
- **Phishing inside a frame.** A peer can embed a fake login page. Mitigations: never auto-opened, the bar shows the real hostname as text, the frame has a visible border. Residual risk accepted for v1.
- **Sites that block framing look broken.** Undetectable from the page. Mitigated by the hint and Open in new tab. Expect "it's blank" feedback for big sites (Google, GitHub, X).
- **YouTube referrer.** The iframe attribute must override the page's `no-referrer` meta. This follows the HTML spec but must be verified by hand in three browsers on a production build; it cannot be tested in jsdom. Fallback if one browser fails: open YouTube in a new tab in that browser.
- **Provider URL formats change.** A failed parse degrades to a `web` card (safe). Stored ids need no migration when an embed URL format changes: only `embedSrc` changes.
- **Paste behavior change.** A pasted lone https link is now a card, not a sticky. Undo, `Turn into note`, or pasting into a note being edited keeps the text.
- **Esc inside an iframe.** Cannot be fixed (cross-origin key events). `Done` is always visible; documented in the shortcuts reference.
- **Older clients** ignore `embed` records until they reload. Confirm an old client does not delete records it cannot parse (it should only leave them out of its store, as for records past the caps).
- **iOS Safari:** scaled-free sizing avoids transform bugs, but touch scrolling inside an iframe on a `touch-action: none` stage needs a manual check; the layer sets `touch-action: auto` on `.ob-embed`.
- **Shared edit points** in `editor.ts` key and paste handlers with plans 01, 02 and 09: keep each change to one branch so rebases stay trivial.
