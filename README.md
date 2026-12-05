# Lil Boardz

Free, open-source whiteboard for brainstorming together. MIT licensed.

> Early development. Placeholder README; final copy coming.

## Develop

```sh
npm install
npm run dev
```

## Layout

- `apps/web` — landing page (`/`) and board app (`/app/`)
- `packages/schema` — shared record schema (zod) and Y.Doc layout, SVG sanitizer, shape pack format
- `apps/web/public/packs` — bundled shape packs, built by `scripts/build-packs.ts` (see [docs/shape-packs.md](docs/shape-packs.md))

## Emoji, stickers and GIFs

- Emoji and stickers are drawn with each viewer's system emoji font. Names and keywords come from [emojibase](https://emojibase.dev) (MIT), generated into `apps/web/src/app/emoji/emoji-data.json` by `npm run gen:emoji -w @open-board/web`.
- GIF search uses GIPHY and is off unless the site is built with `VITE_GIPHY_API_KEY` (repo variable `GIPHY_API_KEY` for the Pages build). Boards store only the GIPHY media id; the app builds the `i.giphy.com` URL itself.

## Web embeds

- Paste or drop a link (YouTube, Vimeo, Loom, Figma, Google Docs/Sheets/Slides, or any https page) to get an embed card. Nothing loads from the site until someone clicks Open; then one sandboxed iframe plays on the board for that viewer only. Boards store provider ids (or a checked https URL for other sites), never an iframe URL.
- The CSP allows framing any https site. Build with `VITE_EMBED_ANY_URL=false` to allow only the built-in providers; other links then open in a new tab.

## Limits

Each board has caps (`MAX_RECORDS`, `MAX_TOTAL_POINTS` in `packages/schema`). They bound what your browser loads and draws, and what you can add. They don't limit the shared document: a peer can still send more, and it syncs and saves in full. Shapes past the caps aren't shown.
