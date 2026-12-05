# R3 plan 06: Embed GIFs (GIPHY link paste/drop + reduced motion)

**Assumption, stated up front:** Nick's ask was cut off at "embed gi". This plan reads it as **"embed GIFs"** (binding cross-plan decision in `BRIEF.md`). Generic website embeds (YouTube, Figma, Loom in an iframe) are **not** in this plan or in R3. If Nick meant those, this plan is still worth shipping, and iframe embeds become a separate, larger feature (new `embed` shape, DOM overlay layer, `frame-src` CSP per provider).

Wave: W1 (parallel with 01-05). Research: `docs/plans/r3/research/gif-embed.md`. Code refs below were re-checked against the working tree on 2026-12-05.

## 1. Goal

Most of GIF support already ships (a `gif` shape, GIPHY search in the picker, canvas playback, MCP create by id). This plan closes the gaps: a pasted or dropped GIPHY link becomes a GIF, GIFs respect Reduce motion, and agents can add a GIF from a link.

### Key decisions for Nick

- I read "embed gi" as "embed GIFs". Pasting or dropping a GIPHY link on the board now makes a playing GIF, and this works even when GIF search is switched off. Embedding websites (YouTube, Figma) is not in this round; say so if that is what you meant.
- With Reduce motion on (in the app or in the computer's settings), GIFs show as a still picture with a Play button. Playing or pausing is per person and is not saved to the board.
- Uploading your own .gif files is not in this round. It needs file storage the app does not have yet; I suggest R4. Dropping a .gif file shows a short message pointing to GIPHY links.
- GIPHY stays the only GIF source (Tenor shut down in June 2026). GIF search still needs the site's GIPHY key. Please confirm the key is set for lilboardz.com and apply for a production key: the starter key allows 100 searches an hour shared by all visitors. AI agents can add GIFs by link but get no GIF search this round.
- The privacy page gets one new line: GIFs load straight from GIPHY, so GIPHY sees the viewer's IP address. We send GIPHY no tracking pings.

## 2. Scope

**In**
1. `parseGiphyUrl()` in `packages/schema` (pure, shared by web and MCP).
2. Paste a GIPHY link (or several, one per line) on the canvas -> `gif` shape(s).
3. Drop a GIPHY link or a GIF dragged from giphy.com (`text/uri-list` / `text/plain`) -> `gif` shape at the drop point.
4. Size correction for link-inserted GIFs once the real aspect ratio is known.
5. Reduced motion: stills on the board, stills in picker previews, per-session Play/Pause in the context bar.
6. Pause all GIF videos when the tab is hidden.
7. Picker copy: "paste a GIPHY link" hint in the no-key empty state.
8. MCP: `props.url` accepted for `gif` in create and update; typings and tool description updated.
9. Docs: `docs/legal/PRIVACY.md` GIPHY line, README line.

**Out (later)**
- Uploading .gif files / an `image` shape / asset store (R4+; see research "Storage").
- Generic iframe embeds.
- MCP `search_gifs` tool (needs a server-side key and shares the 100/hour beta quota; revisit with a production key).
- A second provider (KLIPY). `GIF_PROVIDERS` stays `["giphy"]`.
- Switching to a smaller MP4 rendition. Keep `giphy.mp4` until GIPHY confirms which rebuilt URL patterns it accepts (open question 3). Stored data is id-only, so this can change later with no migration.
- GIPHY analytics pingbacks (decided: never, no tracking ids).
- Resolving short links (`gph.is/...`): they need a network redirect lookup. They keep today's behavior (become a sticky).
- A separate "GIF" toolbar item (stays under the `emoji` tool).

## 3. UX spec

### 3.1 Paste a GIPHY link

- Where: `Cmd/Ctrl+V` with the canvas focused, not while typing (existing guards in `onPaste`).
- Rule: after trimming, split the clipboard text into non-empty lines. If there are 1-20 lines and **every** line parses with `parseGiphyUrl`, insert one GIF per line. Otherwise today's behavior is unchanged (SVG check, then one sticky per line). A GIPHY link mixed with other text stays a sticky.
- Placement: viewport center through `insertMedia` (same as the picker, same as `pasteLines`). Repeats fan out with the existing `mediaFan` offsets, so 20 links do not stack exactly.
- Size: 240 screen px wide, 4:3 until the video loads, then corrected to the real ratio (section 6, step 4). Width stays; height changes; the shape stays centered on the same point.
- Alt text: taken from the link's slug when there is one (`.../gifs/happy-cat-dance-3o7TK...` -> "happy cat dance"), else empty.
- After insert: tool switches to Select, the new GIF (or all new GIFs) is selected. Toast for more than one: `Added N GIFs`. No toast for one.
- Undo: one `Cmd/Ctrl+Z` removes everything the paste added, including the later size correction.
- Duplicate ids are allowed (same GIF twice shares one video).

### 3.2 Drop a GIPHY link

- Dragging a link or a GIF image from a giphy.com tab (or a link from the address bar) onto the board: the drop carries `text/uri-list` and/or `text/plain`. If the first URL parses, insert one GIF centered at the drop point (no fan). If it does not parse, do nothing (do not make a sticky from a drop).
- The drag-over cursor shows "copy" for `text/uri-list` drags as well as files.
- Dropping a `.gif` **file** (alone or with other files): toast `GIF files can't be uploaded yet. Paste a GIPHY link instead.` and stop. Do not send it to the pack importer.
- Browsers that put a `Files` entry and a `text/uri-list` on the same image drag (Firefox does): check the URL first; if it parses, use it and ignore the file.

### 3.3 Reduced motion

"Motion off" = `prefs.reducedMotion` (TopBar toggle, `TopBar.tsx:307`) **or** OS `prefers-reduced-motion: reduce`. One helper: `motionOff()` in `apps/web/src/app/prefs/motion.ts`.

- Board, motion off: every GIF draws its first frame and does not play. A small "GIF" pill (rounded dark chip, white text, bottom-left inside the shape, fixed ~18 screen px tall, hidden when the shape is under 48 screen px wide) marks it as a paused animation. No 15 fps re-render timer runs.
- Board, motion on: unchanged (plays while on screen). No pill while playing.
- Play/Pause: when the selection is GIFs only, the context bar shows one toggle button, label `Play GIF` / `Pause GIF`, `aria-pressed` = playing. It applies to every selected GIF. It works in both modes (motion-on users can pause a distracting GIF). It also shows for locked GIFs, because it changes nothing on the board.
- The override is per GIF id, per browser tab, in memory only. It is not written to the Y.Doc, not synced, not saved, and is cleared when the Reduce motion setting changes or the page reloads.
- Changing the pref or the OS setting takes effect at once (re-render, playing videos pause).
- Picker, motion off: GIF cells show GIPHY's still rendition (`fixed_width_still`). Picking still inserts the animated GIF shape (which then follows the board rule above). Motion on: unchanged animated previews.
- Exports are unchanged (PNG uses the current frame, no pill; SVG links to `giphy.gif`).

### 3.4 Hidden tab

When `document.hidden` becomes true, pause every loaded GIF video and stop scheduling the GIF timer. On return, request one render; visible GIFs resume through the normal draw path.

### 3.5 Picker empty state (no key)

`GifPanel` disabled text becomes two paragraphs: the existing sentence, then `You can still add a GIF: copy a link from giphy.com and paste it on the board.` No link element is needed (if one is added it must be a hard-coded `https://giphy.com` constant, not board data).

### 3.6 Touch, keyboard, a11y

- Touch: paste comes from the OS paste action; Play/Pause is a normal context-bar button (same hit size as the others). No hover-only affordance.
- Keyboard: no new shortcut. Play/Pause is reachable through the context bar's existing focus order. Nothing to register in `keymap.ts` (plan 01); plan 01's reference list and plan 11's tutorial should mention "Paste a GIPHY link to add a GIF" as a non-key tip.
- Screen readers: the shape's `alt` is already what `find` and SVG export use. Toggle has a text label and `aria-pressed`.
- High contrast: the pill uses fixed dark/white, which already passes.

### 3.7 Edge cases

- Link to a GIF GIPHY has removed, or an id that never existed: the shape is created (we cannot know offline); it shows the existing "GIF" placeholder. Same as today for MCP-created GIFs.
- Board at `MAX_RECORDS`: `store.put` already refuses; `insertMedia` behavior is unchanged.
- Paste of 21+ GIPHY links: falls through to stickies (cap guards against a huge paste creating many videos; `MAX_GIFS=64` videos stay loaded at most anyway).
- iOS Safari may not fire `loadeddata` for a video that never plays. Then a motion-off GIF shows the "GIF…" placeholder until the user taps Play (a user gesture, so `play()` works). See Risks.
- Viewers on other peers: they get the 4:3 box for a moment, then the corrected size via sync. Only the inserting client writes the correction.

## 4. Decisions on research open questions

1. **GIFs vs generic embeds:** GIFs (BRIEF). Stated at the top and in Key decisions.
2. **Is the GIPHY key set / beta or production:** cannot be checked from here. The plan does not depend on it: link paste works with no key. Action for Nick listed in Key decisions. Nothing in code changes with the key type.
3. **Rebuilt `i.giphy.com` URLs and small rendition:** keep the current `gifMediaUrl` and `giphy.mp4`. Do not add a rendition format in R3. Raise it in the production-key review.
4. **GIF uploads:** not R3. Recommend R4 with an asset store. The drop handler says so in a toast.
5. **KLIPY:** not now. GIPHY only.
6. **Pingbacks:** never.
7. **http links:** accepted by the parser (we only take the id; the app always builds an https URL).
8. **Parser return type:** `{ gifId, alt } | null`, not a bare id, so paste and MCP both get slug alt text.
9. **Per-shape "play once":** replaced by a simpler Play/Pause toggle (loops until paused).
10. **Unified animation scheduler with flow play-through:** not built here. Plan 07 owns any shared scheduler; this plan only makes the existing GIF timer respect `motionOff()` and tab visibility.

## 5. Dependencies and conflict handling

- **Plan 04 (theme-hover) owns `apps/web/src/app/prefs/motion.ts`.** This plan needs `motionOff()` and `onMotionChange()` from it.
  - If the file exists when this plan executes: import `motionOff`. If `onMotionChange` is missing, add it there (additive, signature below) and note it in the PR.
  - If it does not exist: create it exactly as in step 2 (this is what the BRIEF tells the first executor to do). `ui/toolbarDrag.ts` must then import from it; do not leave a second copy. Today `motionOff` has no importers outside `toolbarDrag.ts` (checked), so the move touches one file.
- **Plan 01 (keymap):** no new shortcut, no dependency. Send plan 01 the tip text for the reference list.
- **Plan 07 (flow play-through):** both touch `renderEnv().animate` / the render loop in `editor.ts` (~`:1183`, `:1212`). Keep this plan's edit there to the two small changes in step 5 so a rebase is trivial.
- **Plan 02/03/08 etc.:** `editor.ts` `onPaste` (`:2476`) and `App.tsx` `onDrop` (`:242-275`) are not touched by other R3 plans as far as the BRIEF lists; text commands (09) hook key input, not paste.
- **Default styles thread:** GIFs have no style props; nothing to do. If that thread adds a default-style resolver inside `baseShape()`, `gif` must be skipped there (their concern; mention in PR).
- **Toolbar customization:** untouched.
- **Version history:** GIF records are tiny; the play/pause override is not in the doc, so snapshots are unaffected.
- **Audience engagement (PR #56):** if it adds GIF reactions it should reuse `parseGiphyUrl` and `emoji/giphy.ts`.
- **Context bar:** new section file `sections/GifSection.tsx`; one added line in `ContextBar.tsx` (~`:166`). Other plans add buttons to `CommonSection`/`ContextBar` too; conflicts are line-level only.

## 6. Implementation steps (small commits, in order)

Run `npm run typecheck && npm test` after each commit.

### Commit 1: `parseGiphyUrl` in schema

File: `packages/schema/src/index.ts`, directly after `gifMediaUrl` (`:186-191`).

```ts
export interface GiphyRef { gifId: string; alt: string }
/** GIPHY page or media link -> media id (+ alt from the slug). null for anything else. Never returns a URL. */
export function parseGiphyUrl(text: string): GiphyRef | null
```

Rules (implement with `new URL()`, no regex on the whole string):
- Input: `text.trim()`; reject if empty, longer than 2048 chars, or containing whitespace.
- `URL` must parse; `protocol` is `https:` or `http:`; `username`, `password` and `port` are empty.
- `hostname` (lowercased) must be exactly one of: `giphy.com`, `www.giphy.com`, `i.giphy.com`, `media.giphy.com`, `media0.giphy.com` ... `media4.giphy.com`. Use a `Set`, not `endsWith`.
- Path segments = `pathname.split("/").filter(Boolean)`. Query and hash are ignored.
- Page hosts (`giphy.com`, `www.giphy.com`):
  - `gifs/<seg>` , `gifs/<user>/<seg>`, `stickers/<seg>`, `stickers/<user>/<seg>`: take the **last** segment; id = text after the last `-` (whole segment if no `-`); alt = text before the last `-`, with `-` -> space, trimmed, max 200 chars (empty if no `-`).
  - `embed/<id>`: id = segment 2, alt "".
  - `media/<id>/<file>` and `media/v1.<token>/<id>/<file>`: same as media hosts below.
  - Anything else (including `clips/...`, which are videos with sound): null.
- Media hosts (`media*.giphy.com`, `i.giphy.com`):
  - `media/<id>/<file>`; `media/v1.<token>/<id>/<file>` (segment 2 starts with `v1.`); `<file>` must match `/^[A-Za-z0-9_-]+\.(gif|webp|mp4)$/`.
  - `i.giphy.com` only: also `<id>.(gif|webp|mp4)` as a single segment.
  - alt "".
- Final gate: `GifId.safeParse(id).success`, else null. Return `{ gifId: id, alt }`.

Export it from the package entry (it is in `index.ts`, so it is already exported).

### Commit 2: reduced-motion helper

File: `apps/web/src/app/prefs/motion.ts` (create only if plan 04 has not; see section 5).

```ts
import { prefs } from "./prefs";
/** True when the app pref or the OS asks for reduced motion. */
export function motionOff(): boolean            // body moved verbatim from ui/toolbarDrag.ts:29-36
/** Calls back when either source changes. Returns an unsubscribe. */
export function onMotionChange(cb: () => void): () => void
```

`onMotionChange`: remember `let last = motionOff()`; subscribe to `prefs.subscribe` and to `matchMedia("(prefers-reduced-motion: reduce)")` `change` (guard `typeof matchMedia === "function"`, try/catch, support `addEventListener` only); on either, recompute and call `cb` only when the value flipped. Unsubscribe removes both.

File: `apps/web/src/app/ui/toolbarDrag.ts`: delete the local `motionOff` (`:29-36`), `import { motionOff } from "../prefs/motion"`, and drop the now-unused `prefs` import if nothing else uses it. Check with `grep -rn motionOff apps/web/src` that no importer is left behind.

### Commit 3: media.ts - play override, pause on stop, hidden tab, natural size

File: `apps/web/src/app/engine/media.ts` (GIF block `:126-255`).

- New module state: `const playOverride = new Map<string, boolean>();`
- New exports:
  ```ts
  /** Per-session play/pause for one GIF id. null clears the override. */
  export function setGifPlaying(gifId: string, on: boolean | null): void   // set/delete, then notify()
  export function clearGifOverrides(): void                                 // clear, then notify()
  /** Whether this GIF plays, given the board default. */
  export function gifPlays(gifId: string, defaultAnimate: boolean): boolean // playOverride.get(gifId) ?? defaultAnimate
  /** Intrinsic size once loaded, else null. */
  export function gifNaturalSize(gifId: string): { w: number; h: number } | null
  /** Pause every loaded GIF (tab hidden). */
  export function pauseAllGifs(): void
  ```
  `gifNaturalSize`: entry exists, `ready`, `videoWidth > 0 && videoHeight > 0`.
- `drawGif(ctx, s, opts)`: signature unchanged. In the non-`still` path compute `const animate = gifPlays(gifId, opts.animate);` and use it in place of `opts.animate` for the `play()` call and for `drewPlaying`. Add: `if (!animate && !e.video.paused) e.video.pause();`. After the `drawImage` block, when `!animate`, call a new local `pausedPill(ctx, x, y, w, h, zoom)`.
  - The pill needs zoom. Extend opts to `{ animate: boolean; still?: boolean; zoom?: number }` and pass `zoom: z` from `render.ts:610` (the local zoom variable used for `drawEmoji` one line above). Pill: height `18/zoom`, padding `6/zoom`, inset `6/zoom`, font `600 ${11/zoom}px system-ui, sans-serif`, fill `rgba(20,22,26,.72)`, text `#fff`, text "GIF"; skip when `w * zoom < 48`. Skip when `opts.zoom` is undefined.
  - The `still` path stays exactly as is (no pill, no override).
- Hidden tab: at module scope, `if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.hidden) pauseAllGifs(); else notify(); });`. `notify()` on return triggers the editor's existing `onMediaReady` -> `requestRender` (`editor.ts:268`).
- `evict()` unchanged. Overrides for evicted ids stay in the map (a few bytes; cleared on pref change).

File: `apps/web/src/app/engine/render.ts:610`: `drawGif(ctx, s, { animate: !!env.animate, still: !!env.stillMedia, zoom: z });` (confirm the zoom local's name at that spot; `drawEmoji(ctx, s, z)` at `:607` uses it).

### Commit 4: editor - link insert, paste hook, size correction, motion wiring

File: `apps/web/src/app/engine/editor.ts`.

1. Imports: `parseGiphyUrl` from `@open-board/schema`; `gifNaturalSize, clearGifOverrides, gifPlays, setGifPlaying` from `./media`; `motionOff, onMotionChange` from `../prefs/motion`.
2. `renderEnv()` (`:1182-1184`): `animate: !motionOff()`. Export still overrides it to false (`export.ts:56`), unchanged.
3. Render loop (`:1212-1218`): change the condition to `if (endMediaFrame() && !this.gifTimer && !document.hidden)`.
4. Constructor, next to the `onMediaReady` disposer (`:268`): `this.disposers.push(onMotionChange(() => { clearGifOverrides(); this.requestRender(); this.emitUi?.(); }));` Use whatever the class's existing "notify UI listeners" method is called (find it via `uiListeners`); it is needed so the context-bar toggle re-reads its state.
5. New field: `private gifFit = new Map<string, number>();` (shape id -> inserted width).
6. New public method, after `insertMedia` (`:1858-1893`):
   ```ts
   /** GIFs from pasted/dropped GIPHY links. Returns the new shapes (empty if none parsed). */
   insertGifLinks(refs: readonly GiphyRef[], at?: Vec): ShapeRecord[]
   ```
   - Wrap in one undo step: `const step = this.store.beginStep();` then for each ref call `this.insertMedia({ kind: "gif", id: ref.gifId, title: ref.alt, w: 4, h: 3 }, i === 0 ? at : at && { x: at.x + i * 36, y: at.y + i * 24 })`. Check how `insertMedia`'s `store.put` takes `merge` (`store.ts:286`); the simplest route is an optional third param `opts?: { merge?: MergeOpt }` on `insertMedia` passed through to `store.put([parsed], opts)`, with `merge: step` for every call here. `MergeOpt = boolean | UndoStep` (`store.ts:53`), `beginStep()` at `store.ts:~197`.
   - For each created shape: `this.gifFit.set(shape.id, shape.props.w)`.
   - After the loop: `this.setSelection(all ids)`; if more than one, `this.toast(\`Added ${n} GIFs\`)`.
   - Call `this.fitGifs()` once at the end (the video may already be loaded if the same GIF is on the board).
7. New private method `fitGifs()`, also called from the `onMediaReady` callback (change `:268` to `onMediaReady(() => { this.fitGifs(); this.requestRender(); })`):
   - Return at once if `gifFit` is empty.
   - For each `[id, w0]`: `s = this.store.getShape(id)`. Delete the entry and continue if `s` is missing, not a `gif`, locked, or `s.props.w !== w0` (the user already resized). Else `n = gifNaturalSize(s.props.gifId)`; if null, keep waiting. Else `h = Math.max(1, Math.round(s.props.w * n.h / n.w))`; if `Math.abs(h - s.props.h) > 1`, `this.store.update(id, { y: s.y + (s.props.h - h) / 2, props: { h } }, { merge: true })`; delete the entry.
   - `merge: true` folds the write into the previous undo step (`store.ts:176-195`), so undo removes the GIF in one step. If the user did something else in between, the correction merges into that step instead; that is acceptable (noted in Risks).
   - Bound the map: if `gifFit.size > 64`, drop the oldest entries.
8. `onPaste` (`:2476-2485`): replace the tail with
   ```ts
   if (res.kind === "records") return void this.pasteRecords(res.records);
   if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(res.text) && this.pasteSvg(res.text)) return;
   const refs = giphyRefsFromText(res.text);
   if (refs) return void this.insertGifLinks(refs);
   this.pasteLines(res.text);
   ```
   `giphyRefsFromText(text): GiphyRef[] | null` is a small exported function at the bottom of `editor.ts` (or in `clipboard.ts`, which is the better home; export it there and test it in `clipboard.test.ts`): split on `/\r?\n/`, trim, drop empties; null if 0 or more than 20 lines or any line fails `parseGiphyUrl`.
9. New public methods for the context bar:
   ```ts
   /** Selected GIFs: true if all play, false if none, null if mixed or no GIFs. */
   selectedGifsPlaying(): boolean | null
   toggleSelectedGifs(): void   // if all play -> setGifPlaying(id,false) for each; else -> true for each; then requestRender + UI notify
   ```
   Both use `gifPlays(gifId, !motionOff())`.

### Commit 5: drop handling

File: `apps/web/src/app/ui/App.tsx` (`:241-275`).

- `onDragOver`: also accept when `types.includes("text/uri-list")`.
- `onDrop`, after the `PACK_DRAG_TYPE` branch and **before** the `Files` check:
  ```ts
  const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
  const first = uri.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
  const ref = first ? parseGiphyUrl(first) : null;
  if (ref) { e.preventDefault(); editor.insertGifLinks([ref], at); return; }
  ```
  (`#` lines are comments in `text/uri-list`.)
- Inside the `Files` branch, right after `filesFromDrop`: `if (files.some((f) => /\.gif$/i.test(f.path))) return editor.toast("GIF files can't be uploaded yet. Paste a GIPHY link instead.");`
- Update the doc comment above `onDragOver` to list GIPHY links.

### Commit 6: context bar Play/Pause

- New file `apps/web/src/app/ui/contextbar/sections/GifSection.tsx`:
  ```tsx
  export function GifSection({ editor }: SectionProps) {
    const playing = editor.selectedGifsPlaying();
    return (
      <BarGroup label="GIF">
        <BarButton label={playing ? "Pause GIF" : "Play GIF"} pressed={!!playing} onClick={() => editor.toggleSelectedGifs()}>
          <CbIcon name={playing ? "pause" : "play"} />
        </BarButton>
      </BarGroup>
    );
  }
  ```
  Add `play` and `pause` glyphs to `contextbar/icons.tsx` following the existing `CbIcon` pattern (inline SVG paths, original artwork).
- `ContextBar.tsx` (~`:166`, before `CommonSection`): `if (sel.types.length > 0 && sel.types.every((t) => t === "gif")) sections.push(<GifSection key="gif" editor={editor} sel={sel} />);` Note this does **not** use the `has()` helper, because `has()` is false for locked selections and the toggle must still show.
- Make sure the bar re-renders after a toggle: `toggleSelectedGifs` must fire the same UI notification `useUi(editor)` listens to.

### Commit 7: picker - stills under reduced motion, empty-state hint

- `apps/web/src/app/emoji/giphy.ts`: add `still: string | null` to `GifHit`; in `parseGiphyResponse` set it from `safePreviewUrl(g.images?.fixed_width_still?.url)`. Existing test expectation objects gain `still`.
- `apps/web/src/app/ui/EmojiPicker.tsx`:
  - `GifCell` (`:324-336`): `const src = motionOff() && g.still ? g.still : g.preview;`. To react to the pref, read the pref through the component's existing prefs hook if the file has one; otherwise add `const [, bump] = useReducer((n: number) => n + 1, 0); useEffect(() => onMotionChange(bump), []);` in `GifPanel` and `GifStrip` and pass `still: boolean` down.
  - `GifPanel` disabled branch (`:341-348`): add the second `<p className="ob-pick-empty">` from 3.5.
- CSP: no change. Stills are served from `media*.giphy.com`, covered by `img-src https://*.giphy.com` (`vite.config.ts:22`).

### Commit 8: MCP - accept a GIPHY link

File: `packages/mcp/src/schema.ts`.

- New helper next to `cleanIconSvg` (`:84-91`):
  ```ts
  /** GIFs: models usually have a GIPHY link. Turn props.url into the id; the URL is never stored. */
  function gifFromUrl(props: Record<string, unknown>): void
  ```
  - If `props.url === undefined` return.
  - `const ref = typeof props.url === 'string' ? S.parseGiphyUrl(props.url) : null;` If null, throw `z.ZodError` (`path: ['url']`, message `'url must be a giphy.com GIF link (page, embed or media URL)'`).
  - If `props.gifId !== undefined && props.gifId !== ref.gifId`, throw (`path: ['gifId']`, message `'gifId and url point to different GIFs; pass one'`).
  - `props.gifId = ref.gifId; if (!props.alt && ref.alt) props.alt = ref.alt; delete props.url;`
- Call it in `parseProps` (`:119-133`) before the `.strict().parse`: `if (type === 'gif') gifFromUrl(raw);` Note `raw` already has `alt: ''` from `DEFAULTS`, so the `!props.alt` check is what lets the slug alt through.
- Call it in `parsePartialProps` (`:135+`) at the same spot as `cleanIconSvg`: `if (type === 'gif') gifFromUrl(raw);` There `alt` is only set from the slug when the caller did not pass `alt`.
- `GifProps` itself is unchanged and still `.strict()`, so `url` can never reach the doc.

File: `packages/mcp/src/codemode/typings.ts:29`: replace the gif line with
`//  gif    {url:'<giphy.com link>' | gifId:'<GIPHY media id>',alt,w=240,h=180} // link is converted to the id; only the id is stored. Powered by GIPHY.`

File: `packages/mcp/src/tools.ts:314`: append to the `create_shapes` description: ` GIFs: pass props.url with a giphy.com link (or props.gifId).`

No new tool, no `BoardApi` method: `api.create` / `api.update` already route through `parseProps` / `parsePartialProps` (`board/store.ts:204`).

### Commit 9: docs

- `docs/legal/PRIVACY.md`, section "Outside services we use" (`:17-21`), new bullet: `- **GIPHY** serves GIFs. A board with a GIF loads it straight from GIPHY, so GIPHY sees your IP address. GIF search sends your search words to GIPHY. We send no referrer, no cookies and no tracking ids.`
- `README.md:23`: add `A pasted or dropped giphy.com link also becomes a GIF, with or without the key.`
- Do not edit `CLAUDE.md`.

## 7. Schema / data changes

- **None to stored data.** `GifProps` is unchanged: `{ w, h, provider, gifId, alt }`. No migration, full back-compat both ways (old clients render link-pasted GIFs like any other).
- New pure export `parseGiphyUrl` + `GiphyRef` in `packages/schema/src/index.ts`.
- Play/pause state is in-memory only (decided: not in the Y.Doc, not in prefs/localStorage).
- "Stores an id, never a URL" invariant is kept: URLs are parsed at the edge (paste, drop, MCP input) and dropped.

## 8. MCP parity

| Web feature | MCP |
|---|---|
| Paste/drop GIPHY link -> GIF | `create_shapes` / `update_shapes` / code-mode `board.create` / `board.update` accept `props.url` for `gif` (commit 8). |
| Slug -> alt text | Same parser; alt filled when the caller gives none. |
| Reduced motion, Play/Pause | N/A: per-viewer display state, not board data. Nothing an agent can or should set. |
| Hidden-tab pause, picker stills | N/A: client rendering. |
| GIF search | Not added (out of scope, section 2). The tool list is unchanged. |

## 9. Tests (named cases)

`packages/schema/src/index.test.ts` - `describe("parseGiphyUrl")`:
- `page link with slug gives id and alt` (`https://giphy.com/gifs/happy-cat-dance-3o7TKSjRrfIPjeiVyM` -> id + "happy cat dance")
- `page link without slug` (`/gifs/3o7TKSjRrfIPjeiVyM`), `user page link` (`/gifs/user/slug-<id>`), `sticker link`, `embed link`
- `media links` table: `media.giphy.com/media/<id>/giphy.gif`, `media2.giphy.com/media/v1.Y2lk.../<id>/200w.webp`, `i.giphy.com/media/<id>/giphy.mp4`, `i.giphy.com/<id>.gif`, `giphy.com/media/<id>/giphy.gif`
- `ignores query and hash`, `accepts http`, `trims surrounding space`
- `rejects other hosts` table: `evil.com/media/<id>/giphy.gif`, `giphy.com.evil.com/...`, `evilgiphy.com/...`, `media9.giphy.com/...`, `user@giphy.com` form (`https://giphy.com@evil.com/gifs/x-<id>`), a port (`giphy.com:8080`)
- `rejects other schemes` (`javascript:`, `data:`, `ftp:`), `rejects clips`, `rejects bad ids` (3 chars, 65 chars, `..`, `%2e%2e`, id with `_`), `rejects text around a link`, `rejects over-long input`
- `result id always passes GifId and builds an i.giphy.com URL` (feed every accepted case through `gifMediaUrl`)

`apps/web/src/app/prefs/motion.test.ts` (new; skip if plan 04 already covers it, but keep the `onMotionChange` cases):
- `motionOff is true when the pref is on`
- `motionOff is true when the OS media query matches` (stub `matchMedia`)
- `motionOff is false when matchMedia throws or is missing`
- `onMotionChange fires only when the value flips, and stops after unsubscribe`

`apps/web/src/app/engine/media.test.ts` (extend; stub `HTMLMediaElement.prototype.play` with a spy returning a resolved promise, and define `paused` per element):
- `animate:false never calls play()`
- `an override plays a GIF while the default is off` (`setGifPlaying(id, true)` -> `play` called, `endMediaFrame()` true)
- `an override pauses a GIF while the default is on` (`pause` called, `endMediaFrame()` false)
- `clearGifOverrides restores the default`
- `hiding the tab pauses every video` (set `document.hidden` via `Object.defineProperty`, dispatch `visibilitychange`)
- `still drawing ignores overrides and loads nothing` (extends the existing still test)
- `gifNaturalSize is null until the video is ready`

`apps/web/src/app/engine/clipboard.test.ts`:
- `giphyRefsFromText: one link`, `several links, one per line`, `null when any line is not a GIPHY link`, `null over 20 lines`, `null for empty text`

`apps/web/src/app/engine/editor.test.ts` - `describe("GIPHY links")` (use the file's `mk()` helper, `:31`):
- `insertGifLinks makes a gif shape with id and slug alt, selected, tool = select`
- `insertGifLinks at a point centers the GIF there`
- `several links make several GIFs and one undo removes them all`
- `pasting a GIPHY link makes a gif, not a sticky` (dispatch a `paste` event with a stub `clipboardData`; follow how existing paste tests do it, or call the handler through the same path they use)
- `pasting another URL still makes a sticky`
- `pasting a GIPHY link with extra text makes stickies`
- `size is corrected once the video size is known, and undo still removes the GIF in one step` (mock `./media` `gifNaturalSize` to return `{w:200,h:100}`, fire the media-ready listener; expect `h/w` close to 0.5 and the shape's center unchanged)
- `no correction after the user resized it`
- `renderEnv().animate follows the reduced-motion pref`
- `toggleSelectedGifs flips selectedGifsPlaying`

`apps/web/src/app/emoji/catalog.test.ts` (where `parseGiphyResponse` is tested, `:37`):
- `keeps the still rendition when it is a GIPHY https URL`, `still is null when missing or off-host`

`apps/web/src/app/ui/contextbar/ContextBar.test.ts`: only if it already has a pure section-selection helper to extend; otherwise no UI test (the logic lives in the editor methods tested above).

`packages/mcp/test/store.test.ts` (extend the emoji/gif case at `:29-49` or add `it('gif from a GIPHY link')`):
- `create with props.url stores the id and slug alt, and no url key` (assert the raw Y.Map props JSON has no `url` and contains no `"http"`)
- `explicit alt wins over the slug`
- `url on another host is rejected`, `non-string url is rejected`
- `url and a different gifId together are rejected; the same id is fine`
- `update with props.url swaps the gif id`
- `url on a non-gif type is still rejected` (strict schema)

`packages/mcp/test/script.test.ts` (code mode): `board.create({type:'gif',props:{url}}) works in a script` (one case, mirroring an existing create case).

## 10. Acceptance criteria

- [ ] Pasting `https://giphy.com/gifs/<slug>-<id>` on the canvas creates one selected `gif` shape that plays; the record holds only the id.
- [ ] Pasting 3 GIPHY links on 3 lines creates 3 GIFs; one undo removes all 3.
- [ ] Pasting any non-GIPHY URL, or a GIPHY link plus other text, behaves exactly as before.
- [ ] Dragging a GIF from giphy.com onto the board creates a GIF at the drop point. Dropping a `.gif` file shows the "can't be uploaded yet" toast and imports nothing.
- [ ] A link-inserted GIF settles to its real aspect ratio without moving its center; other peers see the same final size.
- [ ] With Reduce motion on (app pref or OS), GIFs are still, show the "GIF" pill, and no 66 ms timer runs. Turning it off resumes playback without a reload.
- [ ] Selecting GIFs shows Play GIF / Pause GIF; it works with motion on and off, on locked GIFs, and writes nothing to the Y.Doc (check: no Yjs update fires on toggle).
- [ ] Picker previews are stills under reduced motion.
- [ ] Hiding the tab pauses all GIF videos; returning resumes visible ones.
- [ ] No-key GIF tab shows the paste hint.
- [ ] MCP: `create_shapes` with `{type:'gif', props:{url:'https://giphy.com/gifs/...'}}` works; stored props contain no URL; bad hosts are rejected with a clear message. Typings and tool description mention `url`.
- [ ] `docs/legal/PRIVACY.md` lists GIPHY.
- [ ] No `innerHTML`, no new CSP origins, no new dependencies, "miro" appears nowhere new.
- [ ] `motionOff` exists only in `apps/web/src/app/prefs/motion.ts`.
- [ ] All named tests in section 9 exist and pass.
- [ ] `npm run typecheck && npm test && npm run build` passes.

## 11. Risks

- **GIPHY terms on rebuilt URLs / original rendition** (pre-existing, not made worse here). Link paste increases GIF use without a key, so resolve it in the production-key review. Mitigation later is a one-line change in `gifMediaUrl`.
- **iOS Safari first frame under reduced motion:** a never-played video may not fire `loadeddata`, leaving the "GIF…" placeholder. Play (a tap) fixes it per GIF. If manual testing shows this is common, follow up with a one-shot `play().then(pause)` on load; not in this plan because it briefly animates against the user's setting.
- **Size-correction undo merge:** `merge: true` joins the previous undo step. If the user acts between insert and video load (typically under a second), the height fix joins that later step, so undoing it also restores the 4:3 height. Cosmetic only.
- **Two clients both correcting:** only the inserting client tracks `gifFit`, so no write fights. A client that reloads before the video loads leaves the GIF at 4:3 (drawn stretched to the box, as any resized GIF is).
- **Slug parsing guesses:** GIPHY slugs put the id last after `-`; ids themselves have no `-`. If GIPHY changes its page URL shape, the parser returns null and the link becomes a sticky (safe failure).
- **Shared edit points:** `editor.ts` render env / paste and `motion.ts` are touched by plans 04 and 07. Keep those edits minimal and land `motion.ts` first, by whichever of 04/06 executes first.
- **Paste surprise:** someone who wants the link text as a sticky now gets a GIF. Undo, or paste it into a note being edited (paste while typing is untouched).
- **Privacy:** more boards will fetch from GIPHY for every viewer. Covered by the new privacy line; no referrer or credentials are sent (existing `<meta name=referrer>` and `crossOrigin="anonymous"`).
