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

## Version history

Boards save a version about every 30 minutes while people edit, and anyone can name one (Board menu, or Ctrl/Cmd+Alt+S). Versions are stored inside the board, so everyone with the link sees them. Open Version history to look at an old version read-only and restore it; restoring saves the current board first and can be undone. Keeps the last 30 autosaves and 40 named versions (about 6 MB in all).

## Limits

Each board has caps (`MAX_RECORDS`, `MAX_TOTAL_POINTS` in `packages/schema`). They bound what your browser loads and draws, and what you can add. They don't limit the shared document: a peer can still send more, and it syncs and saves in full. Shapes past the caps aren't shown.
