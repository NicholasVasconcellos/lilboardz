# 11. Pin on image (kind `"pin"`)

Status: plan only. Builds on `00-architecture.md` and `01-engage-core-and-join.md` (01 is written in parallel;
this plan assumes the 00 interfaces: `ActivityKind` registry, `activity` shape with `props = { w, h, def, results }`,
engage doc maps `engage` / `activities` / `responses`, the bridge, the join page, the five MCP tools).
Where 01 names a folder or helper differently, follow 01 and keep the content of this plan.

Three things in this plan go beyond 00. They are listed in section 12 ("Proposed change to 00") and must be
agreed before step 1.

## 1. Summary and user stories

The facilitator shows a picture (a map, a floor plan, a design mock, a frame of the board). Each participant taps
the picture on their phone to drop 1 to N pins. The card on the board shows all pins as dots or as a heatmap.
The facilitator can mark a correct area and reveal it.

- Facilitator: "I pick a frame on my board (or upload a picture), ask 'Where should we open the next office?',
  start it, and watch pins appear on the card. I can hide incoming pins until everyone has answered, switch
  between dots and heatmap, and reveal the correct area."
- Participant (phone): "I open the join link, see the picture, pinch to zoom, tap to drop my pin, drag it to fix
  it, and send. I can change my pins until the host stops the activity."
- Participant who cannot tap precisely or uses a keyboard or switch: "I pick a grid cell (A1 to F6) instead."
- Board viewer: "I see the picture with the dots or heatmap and the number of responses, live, with no names
  when the activity is anonymous."
- AI agent (MCP): "I create a pin activity on the frame 'Floor plan', start it, read where people pinned as a
  6 x 6 grid of counts plus the share inside the correct area, and export the hot spots as stickies."

## 2. Research

| Tool | Behavior | Source |
|---|---|---|
| Mentimeter "Pin on image" | Upload one image. Participants tap to place a pin and can pinch to zoom first (example: a city on a world map). Optional correct area: adjust a region, "Set correct area"; presenter shows/hides it with Enter. States that people with visual impairments cannot use it. | https://help.mentimeter.com/en/articles/4582546-pin-on-image |
| AhaSlides "Pin on image" | Pins per participant: default 1, max 10. Drag a pin before submitting. "Show results manually" hides pins from participants. Close pins merge into a bigger pin with a count. Crop tool on upload. Upload max 15 MB, JPEG/PNG/GIF/SVG. Unscored; a separate quiz slide has the correct area. | https://docs.ahaslides.com/using-slide-types/using-the-pin-on-image-slide |
| Wooclap "Find on image" | Correct zones are circles or rectangles, more than one allowed. "Multiple answers" setting. A second tap before submit replaces the first. Formats jpg/png/gif. | https://docs.wooclap.com/en/articles/3849719-find-on-image |
| Kahoot "Pin answer" | Correct area drawn by the host; correct = pin inside the area. Player moves the image under a fixed pin. All answers shown together when time is up. No GIF or video. | https://support.kahoot.com/hc/articles/27330153231635 |
| Poll Everywhere "Clickable image" | Not verified: both help pages returned only navigation when fetched. Not used as a source. | https://support.polleverywhere.com/hc/en-us/articles/1260801546470-Clickable-image-questions |
| Miro Engage | No pin-on-image activity (00 lists Mentimeter as the only source for 11). | 00-architecture.md |

What we copy:
- Tap to place, drag to move, pinch to zoom (Mentimeter, AhaSlides).
- 1 to 10 pins per participant, default 1 (AhaSlides).
- Optional correct area, rectangle or ellipse, up to 4 (Mentimeter, Wooclap); reveal is a presenter toggle.
- Hide incoming pins (AhaSlides "Show results manually") through the common `hideResults`.
- Dots on the image as the default result.

What we add:
- Heatmap view (none of the pages above document one; it reads better past about 50 pins).
- A grid cell picker, so the activity is usable without precise pointing. Mentimeter documents no fallback.
- "From the board": a frame or the selection as the picture.

What we skip, and why:
- Stock photo / Wikimedia / GIF pickers: new external origins and licences. Upload and board capture cover it.
- Crop tool: capture a frame or crop before upload. Later if asked.
- Timer and points: the shared timer runs next to any activity (00, 2); scoring belongs to quiz (08).
- Pin merging with hover counts: no hover on a canvas card; the heatmap covers density.
- Animated images: first frame only.

## 3. Findings in the repo that shape the design

- The board has no image shape. `ShapeRecord` has `sticky, text, geo, arrow, draw, frame, icon, emoji, gif`
  (`packages/schema/src/index.ts`). `media.ts` draws emoji and GIPHY videos only. So "an image already on the
  board" means a rendered region: a frame, or the selection.
- `exportPng` (`apps/web/src/app/engine/export.ts`) already renders any set of shapes to a canvas, with
  `stillMedia: true` and `crossOrigin = "anonymous"` on GIF videos, so the canvas is not tainted.
- `props` is stored as one JSON value per record (CLAUDE.md). The bridge rewrites `props.results` up to once a
  second. If the picture sat in `props.def`, every results write would resend the whole picture to every board
  peer. So the picture must not be in `props`.
- CSP (`vite.config.ts`) already has `img-src 'self' data: blob:`. No CSP change is needed as long as the picture
  travels inside the Y.Doc and is shown through a `blob:` URL.
- `.openboard` files serialize records only (`engine/file.ts`).

## 4. Image decision

Decision: the picture is a downscaled JPEG stored as bytes (`Uint8Array`) in a media map, once, and referenced
from the def by content hash. Both sources end in the same pipeline:

| Source | How |
|---|---|
| Board region | Facilitator picks "Use frame" (frame under or around the card, or a frame list) or "Use selection". Rendered with the `exportPng` pipeline at capture time. It is a snapshot: later board edits do not change it. "Retake" captures again. |
| Upload | `<input type="file" accept="image/png,image/jpeg,image/webp,image/gif">`, decoded with `createImageBitmap(file, { imageOrientation: "from-image" })`. SVG upload is refused ("Add the SVG to the board and use a frame"). |

Both: draw on a canvas with a white background, longest side at most `MAX_PIN_IMAGE_SIDE`, encode with
`canvas.toBlob("image/jpeg", q)`. Re-encoding drops EXIF data (location, device), which the audience would
otherwise receive.

Options considered:

| Option | Verdict |
|---|---|
| Data URL inside `def` | Rejected. Base64 adds 33%, and every results write resends it (section 3). `get_shape` in MCP would return the blob. |
| Render the board region on each phone | Rejected. The audience has no board access (00, 3.1) and the join page must not load the engine. |
| External image URL | Rejected. Needs a host and a new CSP origin, and lets board data point phones at any server. |
| Bytes in a media map, referenced by hash | Chosen. |

Encode ladder (stop at the first result of at most `MAX_PIN_IMAGE_BYTES`):
`(1280, 0.8) -> (1280, 0.65) -> (1024, 0.7) -> (1024, 0.55) -> (800, 0.6) -> (800, 0.45)` as (longest side, quality).
If the last still does not fit, show "This picture is too detailed. Try a smaller area or a simpler picture."

Risk to check before anything else (step 0): y-webrtc sends each sync message as one data channel message, and
browsers limit that size (Chromium advertises 256 KiB). I have not measured whether a first sync of an engage
doc holding a 150 kB picture gets through. Step 0 measures it with two real browsers. If it fails, set
`MAX_PIN_IMAGE_BYTES = 48_000` and drop the 1280 rungs; nothing else in this plan changes.

## 5. UX spec

### 5.1 Facilitator: card on the canvas

Created from 01's activity menu ("Pin on image"). Default card 480 wide. Layout, top to bottom:
- Header (01's card frame): kind icon, title, state chip.
- Picture area: the picture drawn with "contain" fit inside a box 480 x 300 (the card height follows the
  picture's aspect ratio, clamped so the picture box is between 180 and 480 high). Results are drawn over it.
- Footer: "12 responses · 15 pins", the Dots/Heatmap switch, and after reveal "7 of 12 in the correct area".

Editor (01's side panel or popover for the selected card; draft or stopped only):

| Field | Control | Default | Limit |
|---|---|---|---|
| Question | text | "Where would you put your pin?" | `MAX_ACTIVITY_TITLE` from 01 |
| Picture | "Use frame", "Use selection", "Upload", "Retake", "Remove" | none | section 4 |
| Picture description | text ("Describe the picture for people who cannot see it") | frame name, or file name without extension | `MAX_PIN_ALT` = 300 |
| Pins per person | stepper | 1 | 1 to `MAX_PINS_PER_PERSON` = 10 |
| Correct area | "Add area" then drag/resize a rectangle or ellipse on the picture preview; "Remove" per area | none | `MAX_PIN_AREAS` = 4, each side at least `MIN_PIN_AREA` = 0.02 |
| Show results as | Dots / Heatmap | Dots | |
| Anonymous | switch (common) | on | |
| Presenter can answer | switch (common) | off | |

- Start is disabled without a picture; tooltip "Add a picture first".
- Changing the picture, or removing it, when responses exist asks: "Changing the picture clears the pins. Continue?"
  and then resets (revision + 1). Pins are positions on that exact picture.
- "Use frame" when the card itself lies inside the frame: the capture skips all `activity` shapes.

### 5.2 Card states

| State | Picture area | Footer |
|---|---|---|
| Draft, no picture | Placeholder with picture icon and "Add a picture" | "Draft" |
| Draft, picture | Picture; correct areas outlined (dashed) so the facilitator sees them | "Draft · 1 pin per person" |
| Picture pending (created by MCP from a shape, not captured yet) | Placeholder "Capturing the picture…" | "Draft" |
| Picture missing (media entry gone) | Placeholder "Picture missing" and, when editable, "Retake" / "Upload" | |
| Open | Picture + live dots or heatmap. Correct areas not drawn unless revealed | "Open · 12 responses · 15 pins" |
| Open, results hidden | Picture only | "Open · 12 responses · results hidden" |
| Closed | Picture + final dots or heatmap | "Closed · 12 responses · 15 pins" |
| Closed, revealed | Same + correct areas (green dashed outline over a white under-stroke, check mark at the top-left corner) | "… · 7 of 12 in the correct area" |
| Reset | Picture, no pins | "Draft" (01's rule for the state after reset) |

Controls on the card in addition to the common ones (Start, Stop, Hide/Show results, Reset, Edit, Export):
- Dots / Heatmap switch: writes `def.display`; allowed in every state.
- "Reveal correct area" / "Hide correct area": only when at least one area exists; writes `def.revealCorrect`;
  allowed in every state. Label when open: "Reveal correct area (participants will see it)".

Drawing:
- Dot: radius 7 card px, fill theme accent at 0.6 alpha, 2 px white ring, 1 px `rgba(0,0,0,0.35)` outer ring.
  The two rings keep dots visible on light and dark pictures. Overlapping dots darken.
- Heatmap: for every non-empty cell of the 24 x 24 grid, one radial gradient blob centred on the cell, radius
  1.6 cells, theme accent, centre alpha `0.15 + 0.6 * count / maxCount`, edge alpha 0. One hue, no rainbow.
- More than `MAX_PIN_RESULT_POINTS` pins in dots view: the note "Showing 600 of 843 pins" in the footer.
- PNG export works through `drawShape` (preload the picture like `preloadIcons`). SVG export embeds the picture
  as `<image href="data:image/jpeg;base64,…">` and draws dots as circles; the heatmap exports as dots.

### 5.3 Participant: join page

All copy below is final. Layout works at 320 px wide; every control is at least 44 px.

1. Activity screen
   - Title (question) as `h1`.
   - Hint: "Tap the picture to drop a pin." (1 pin) or "Tap the picture to drop up to 3 pins." (N pins).
   - Stage: the picture, fitted to the width, height at most 60% of the viewport (`60dvh`), so the page can
     scroll past it. `touch-action: none` on the stage.
   - Under the stage: zoom buttons "Zoom out", "Zoom in", "Reset zoom" (icons with those accessible names);
     counter "1 of 3 pins"; a list of placed pins, each row "Pin 1 · C4" with a "Remove" button;
     the toggle "Pick a grid square instead"; the primary button "Send".
   - While the picture loads: grey box with "Loading the picture…". After 15 s without the bytes:
     "The picture has not arrived yet. Keep this page open." If the bytes fail the checks in section 6.4:
     "This picture can't be shown. Ask the host to restart the activity."
2. Placing
   - Tap (one pointer, moved less than 10 px, up within 500 ms): drop a pin with its tip at the tap point.
     With all pins used and N = 1 the tap moves the pin. With N > 1 the counter shakes once (no shake with
     `prefers-reduced-motion`) and a status line says "You've used all 3 pins. Remove one to place it elsewhere."
   - Drag a pin (44 px hit area around its head): moves it. While dragging the pin is drawn 36 px above the
     finger with a thin line to the exact point, so the finger does not cover the target.
   - Two pointers: pinch zoom from 1x to 5x around the pinch centre. One-finger drag on the picture when
     zoomed: pan. Pan is clamped to the picture. Mouse: wheel zooms, drag pans when zoomed.
   - Pins keep a constant screen size at every zoom.
3. Grid picker ("Pick a grid square instead")
   - The stage shows a 6 x 6 grid over the picture with labels A1 to F6 (columns A to F, rows 1 to 6).
   - Below it, a real `<table>` of 36 toggle buttons with names like "C4, row 4, column C". Pressing one places
     a pin at the centre of that square; pressing it again removes that pin. Arrow keys move between squares.
   - The picture description (alt text) is shown as text above the grid.
4. Send
   - "Send" is disabled with zero pins. On press: write the response, show "Sent. You can move your pins until
     the host stops the activity." and change the button to "Update" (disabled until something changes).
   - Offline or no peers: 01's queue; copy "You're offline. Your pins will be sent when you're back online."
5. After send
   - Results hidden: only the participant's own pins.
   - Results shown: other pins as smaller grey dots (radius 4) under the participant's own pins; with more than
     150 other pins the page draws the heatmap instead.
6. Closed
   - Stage read only. "The host stopped this activity." Unsent pins are discarded with
     "The activity ended before your pins were sent."
   - After reveal: correct areas outlined, and "Your pin is inside the correct area." /
     "Your pin is outside the correct area." / for N > 1 "2 of your 3 pins are inside the correct area."
7. Reset by the host: pins cleared, status "The host restarted this activity."

Validation on the phone: coordinates are clamped to 0..1 and rounded to 4 decimals; at most `def.maxPins` pins;
two pins on the exact same point count once.

### 5.4 Accessibility

- Stage: `role="group"`, `aria-label` = "Picture: " + description. It is focusable. Arrow keys move a crosshair by
  2% (with Shift 10%), Enter or Space drops or picks up a pin at the crosshair, Delete removes the focused pin,
  `+` / `-` / `0` zoom. Each pin is a focusable button named "Pin 1 at C4".
- Every change is announced through one `aria-live="polite"` line ("Pin 1 placed at C4", "Pin 1 removed").
- The grid picker is the documented path for screen readers, switch users and anyone who cannot point precisely.
- Limit, stated in the facilitator help text: a person who cannot see the picture depends on the picture
  description. The editor shows "Describe the picture so everyone can answer" under the description field.
- Results on the card are a canvas. 01's accessible results summary for the selected card gets the 6 x 6 counts
  as a table ("C4: 7 pins"), busiest squares first.
- Colour is never the only signal: correct areas have a dashed outline and a check mark; in/out is text.
- `prefers-reduced-motion`: no drop animation, no shake, no animated zoom.

### 5.5 Theming

- Card chrome comes from 01's card frame and the active theme tokens. Dots and heatmap use the theme accent.
  The rings (white, translucent black) and the white picture background are fixed, because they sit on an
  arbitrary picture and not on the theme surface.
- The picture is never tinted, blurred or drawn under glass effects.
- Join page: 01's CSS variables only. Own pins use the accent, other pins `#6b7280` at 0.7 alpha with a white ring.
- Add the card to `apps/web/src/app/ui/collab/theme.test.ts`-style checks if 01 adds activity cards there.

## 6. Data model

File: `packages/schema/src/engage/pin.ts` (registry entry) and `packages/schema/src/engage/media.ts` (bytes checks).

### 6.1 Constants

```ts
export const MAX_PIN_IMAGE_BYTES = 150_000;     // encoded picture, bytes (see step 0 for the fallback 48_000)
export const MAX_PIN_IMAGE_SIDE = 1280;         // px, longest side
export const MIN_PIN_IMAGE_SIDE = 16;           // px, shortest side
export const MAX_PIN_ALT = 300;
export const MAX_PINS_PER_PERSON = 10;
export const MAX_PIN_AREAS = 4;
export const MIN_PIN_AREA = 0.02;               // min width and height of a correct area, normalized
export const PIN_GRID = 24;                     // heat grid is PIN_GRID x PIN_GRID, row-major
export const PIN_PICKER = 6;                    // picker grid; PIN_GRID / PIN_PICKER must be an integer
export const MAX_PIN_RESULT_POINTS = 600;       // dots stored in the board snapshot
export const PIN_POINT_SCALE = 1000;            // snapshot points are integers 0..1000
export const PIN_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MEDIA_MAP = "engageMedia";         // board doc root map
export const ENGAGE_MEDIA_MAP = "media";        // engage doc root map
export const MAX_BOARD_MEDIA_BYTES = 2_000_000; // all pictures of one board
export const MAX_ENGAGE_MEDIA_ENTRIES = 2;      // pictures kept in the engage doc
// from 00: MAX_RESPONDENTS = 200
```

### 6.2 Schemas

```ts
const unit = z.number().finite().min(0).max(1);
const MediaId = z.string().regex(/^[0-9a-f]{32}$/);        // first 32 hex chars of SHA-256(bytes)

export const PinImageRef = z.object({
  id: MediaId,
  mime: z.enum(PIN_IMAGE_MIMES),
  w: z.number().int().min(MIN_PIN_IMAGE_SIDE).max(MAX_PIN_IMAGE_SIDE),
  h: z.number().int().min(MIN_PIN_IMAGE_SIDE).max(MAX_PIN_IMAGE_SIDE),
  bytes: z.number().int().min(1).max(MAX_PIN_IMAGE_BYTES),
  alt: z.string().max(MAX_PIN_ALT),                          // cleanText'ed
});

export const PinSource = z.discriminatedUnion("type", [
  z.object({ type: z.literal("upload") }),
  z.object({ type: z.literal("shapes"), ids: z.array(ShapeId).min(1).max(50) }),   // a frame, or the selection
]);

export const PinArea = z.object({
  shape: z.enum(["rect", "ellipse"]),
  x: unit, y: unit,                                           // top-left of the box
  w: z.number().finite().min(MIN_PIN_AREA).max(1),
  h: z.number().finite().min(MIN_PIN_AREA).max(1),
}).refine((a) => a.x + a.w <= 1 + 1e-9 && a.y + a.h <= 1 + 1e-9, "area outside the picture");

export const PinDef = z.object({
  kind: z.literal("pin"),
  ...commonDef,                                               // 01: title, anonymous, presenterCanAnswer
  image: PinImageRef.nullable(),                              // null: no picture yet, cannot start
  source: PinSource.nullable(),                               // where the picture came from / should come from
  maxPins: z.number().int().min(1).max(MAX_PINS_PER_PERSON),
  correct: z.array(PinArea).max(MAX_PIN_AREAS),
  revealCorrect: z.boolean(),
  display: z.enum(["dots", "heatmap"]),
});
// defaults(): { kind: "pin", title: "Where would you put your pin?", anonymous: true, presenterCanAnswer: false,
//               image: null, source: null, maxPins: 1, correct: [], revealCorrect: false, display: "dots" }

export const PinPoint = z.object({ x: unit, y: unit });
export const PinResponse = z.object({ pins: z.array(PinPoint).min(1).max(MAX_PINS_PER_PERSON) });

export const PinResults = z.object({
  kind: z.literal("pin"),
  rev: z.number().int().min(0),
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  pins: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_PINS_PER_PERSON),
  grid: z.array(z.number().int().min(0)).length(PIN_GRID * PIN_GRID),   // counts of all pins, row-major
  points: z.array(z.number().int().min(0).max(PIN_POINT_SCALE))         // [x0, y0, x1, y1, …]
    .max(MAX_PIN_RESULT_POINTS * 2).refine((p) => p.length % 2 === 0),
  truncated: z.boolean(),                                               // pins > points.length / 2
  correct: z.object({ respondents: z.number().int().min(0), pins: z.number().int().min(0) }).nullable(),
});
```

Snapshot size: grid about 1.2 kB, points at most about 5 kB. The board record stays under 8 kB plus the def.

Published def (what the audience can read):

```ts
// registry hook, see section 12
toPublic(def) = def.revealCorrect ? { ...def, source: null } : { ...def, source: null, correct: [] }
```

### 6.3 Y.Doc keys

| Doc | Key | Value | Writer |
|---|---|---|---|
| Board | `records[shapeId].props.def` | `PinDef` (reference to the picture, never the bytes) | facilitator, MCP |
| Board | `records[shapeId].props.results` | `PinResults` or null | bridge |
| Board | `getMap("engageMedia")[mediaId]` | `Uint8Array` | facilitator tab on capture/upload, MCP on create |
| Engage | `getMap("activities")[activityId]` | `PublishedActivity` with `def = toPublic(def)` | bridge |
| Engage | `getMap("media")[mediaId]` | `Uint8Array` | bridge on publish |
| Engage | `getMap("responses")["${activityId}|${participantKey}"]` | `ResponseEnvelope<PinResponse>` | that participant |

- `engageMedia` is a root map of its own, so it is outside the undo scope: undoing "delete card" brings back a
  card whose picture is still there.
- One response key per participant, whole value replaced on every Send/Update (ballot pattern).

### 6.4 Media checks (`engage/media.ts`, pure, no DOM, shared by web, join page, MCP)

```ts
sniffImage(bytes: Uint8Array): { mime, w, h } | null
  // magic bytes + header parse only: JPEG (SOI, first SOFn marker), PNG (signature + IHDR),
  // WebP (RIFF/WEBP + VP8 / VP8L / VP8X header). Anything else -> null.
checkMedia(ref: PinImageRef, bytes: unknown): Promise<boolean>
  // bytes instanceof Uint8Array, bytes.length === ref.bytes <= MAX_PIN_IMAGE_BYTES,
  // sniffImage(bytes) equals { ref.mime, ref.w, ref.h }, sides within MIN/MAX,
  // hex(SHA-256(bytes)).slice(0, 32) === ref.id   (crypto.subtle, browser and Node)
mediaId(bytes): Promise<string>
```

Every reader calls `checkMedia` before it makes a `Blob`. Header dimensions are checked before decode, so a small
file that declares a huge size is never decoded. Results are cached per id.

### 6.5 Aggregation

```
aggregate(def, responses):                       // responses: [{ key, env }] already filtered by 01 to this activity
  valid = []
  for { key, env } in responses:
    if env.rev !== current revision: skip        // stale after reset (01 passes the revision; see note)
    r = PinResponse.safeParse(env.data); if !r.success: skip          // malformed
    pins = dedupeExact(r.data.pins.map(round4)).slice(0, def.maxPins) // extra pins dropped, not the response
    valid.push({ key, at: env.at, pins })
  sort valid by (at, key); valid = valid.slice(0, MAX_RESPONDENTS)    // respondent cap, deterministic

  grid = zeros(PIN_GRID * PIN_GRID); all = []
  for v in valid: for p in v.pins:
    cx = min(PIN_GRID - 1, floor(p.x * PIN_GRID)); cy = min(PIN_GRID - 1, floor(p.y * PIN_GRID))
    grid[cy * PIN_GRID + cx] += 1
    all.push(p)

  // dots: when over the cap take pin 1 of every respondent, then pin 2, … so everyone is represented
  if all.length > MAX_PIN_RESULT_POINTS:
    picked = round-robin over valid by pin index until MAX_PIN_RESULT_POINTS
  else picked = all
  q = picked.map(p => [round(p.x * PIN_POINT_SCALE), round(p.y * PIN_POINT_SCALE)])
  sort q by (x, y)                               // order must not group one person's pins or follow keys
  
  correct = null
  if def.correct.length > 0:
    inside = (p) => def.correct.some(a => inArea(p, a))
    correct = { respondents: count(valid, v => v.pins.some(inside)), pins: count(all, inside) }

  return { kind: "pin", rev, respondents: valid.length, pins: all.length, grid,
           points: q.flat(), truncated: all.length > picked.length, correct }

inArea(p, a):
  rect:    a.x <= p.x <= a.x + a.w  and  a.y <= p.y <= a.y + a.h           // edges count as inside
  ellipse: ((p.x - (a.x + a.w/2)) / (a.w/2))^2 + ((p.y - (a.y + a.h/2)) / (a.h/2))^2 <= 1
```

Notes and edge cases:
- Stale `rev`: if 01's `aggregate` signature does not pass the revision, 01 filters stale envelopes before the
  call and `rev` in the snapshot is set by the bridge. Either way a stale response never counts.
- Duplicate keys cannot exist (one map key per participant). A key that does not match
  `${activityId}|${KEY}` exactly, or has extra `|` parts, is ignored.
- `at` comes from the participant's clock. It only decides who is inside the 200 cap. That is acceptable.
- Pins outside 0..1, NaN, Infinity, strings: the whole response fails `PinResponse` and is skipped.
- No picture in the def: `aggregate` still works (coordinates do not depend on the picture). The bridge never
  publishes without a picture.
- Anonymous: the snapshot never holds keys, names or per-person grouping, in both modes. Names exist only in the
  envelopes of the engage doc when `anonymous` is false, and are shown only in MCP raw responses and CSV.
- On the join page `aggregate` runs with the public def. Before reveal `correct` is `[]`, so `results.correct`
  is null there.
- Changing `maxPins` while stopped does not reset: extra pins are dropped at aggregation.
- Changing correct areas never resets: correctness is recomputed.

`exportRows(def, results)`:
- One row per non-empty picker square (sum of its 4 x 4 heat cells), busiest first, at most 36:
  `"C4: 7 pins"`. Colour: none.
- When `results.correct` is set: first row `"In the correct area: 7 of 12 people"`.
- CSV (01's export): the same rows, plus, read from the engage doc while the session is live, one line per pin:
  `x, y, square` and `name` when not anonymous.

## 7. Realtime sync

Facilitator tab, on capture or upload:
1. Encode (section 4) -> `bytes`; `id = mediaId(bytes)`.
2. Check the board budget: sum of valid `engageMedia` entries + `bytes.length <= MAX_BOARD_MEDIA_BYTES`, else
   "This board has too many pictures in pin activities. Delete an old pin activity first."
3. One transaction: `engageMedia.set(id, bytes)` (skip if present) and `props.def.image = ref`,
   `props.def.source = …`.

Facilitator tab, pending capture (def from MCP with `image: null` and `source.type === "shapes"`):
- Any board tab with edit rights that sees such a card, after its store has loaded and icons are preloaded,
  waits a random 0 to 1500 ms, re-reads the def, and if `image` is still null captures and writes as above.
- Two tabs may both capture. The bytes can differ, both entries are valid, the def is last-writer-wins and one
  entry becomes unreferenced (cleaned up later). Harmless.
- If none of the ids exist or the bounds are empty: write `source: null` and the card shows the "Add a picture" state.

Bridge (01), with the additions for this kind:
- Publish (Start, and republish on def edits while open): refuse when `def.image` is null or
  `checkMedia(def.image, engageMedia.get(id))` fails (card shows "Picture missing"). Otherwise, in one engage
  transaction: `media.set(id, bytes)` if absent, delete every `media` key that the activity being published
  does not reference once the map would hold more than `MAX_ENGAGE_MEDIA_ENTRIES`, and write the
  `PublishedActivity` with `toPublic(def)`.
- Reveal: `def.revealCorrect` changes on the board -> republish, now with the areas. Hide again -> republish
  without them. (A phone that already received the areas has seen them; the label says so.)
- Results: 01's throttle (at most one write per second while open, one more on close). Skip the write when the
  new snapshot equals the stored one (compare `JSON.stringify`), so an idle open activity writes nothing.
- Cleanup, when the bridge starts and when a session ends: delete `media` entries in the engage doc that no
  published activity references or that fail the size cap.
- Board media cleanup, on board load only: delete junk `engageMedia` entries, and pictures no `activity`
  record has referenced for 24 hours. The first load that sees a picture unreferenced notes the time in the
  board map `engageMediaOrphans` (outside undo); a reference clears the note. So another tab's undo of a card
  delete, or a capture whose bytes are written before its def, keeps its picture.

Participant (join page):
- Reads `activities[current]`, validates with the registry, then waits for `media[def.image.id]`, runs
  `checkMedia`, builds `URL.createObjectURL(new Blob([bytes], { type: mime }))`, revokes it on unmount or id change.
- Writes only its own response key, on Send/Update, not on every drag. Envelope: `{ rev, at, name?, color?, data }`.
- No awareness data beyond 01's "answered" flag.

Conflict cases:

| Case | Result |
|---|---|
| Two facilitators edit the def | Whole `props` is last-writer-wins, as for every shape. |
| Two bridges write results | Same input, same deterministic snapshot. Harmless (00, 3.2). |
| Participant sends while the host stops | The response lands in the doc; `aggregate` at close includes it if the bridge saw it before its final write. 01's rule on late responses applies unchanged. |
| Participant has an old `rev` (was offline during a reset) | Ignored; the join page sees the new revision, clears its pins and shows "The host restarted this activity." |
| Picture changed while a phone still shows the old one | Changing the picture resets (5.1), so old pins carry an old `rev` and are ignored. |
| A peer overwrites `media[id]` with other bytes | `checkMedia` fails on the hash; phones show "This picture can't be shown"; a bridge that sees the mismatch writes the right bytes again. |
| A peer overwrites the published def to point at other media | Not preventable without auth (00, 3.5). The bridge republishes when the stored published def differs from `toPublic(board def)`. |

## 8. MCP

All changes are additions to 01's unions in `packages/mcp/src/tools.ts`.

`create_activity` input, new union member:

```ts
z.object({
  kind: z.literal("pin"),
  title: z.string().max(MAX_ACTIVITY_TITLE).optional(),
  anonymous: z.boolean().optional(),
  presenterCanAnswer: z.boolean().optional(),
  maxPins: z.number().int().min(1).max(MAX_PINS_PER_PERSON).optional(),
  display: z.enum(["dots", "heatmap"]).optional(),
  correct: z.array(PinArea).max(MAX_PIN_AREAS).optional(),
  // at most one of the three; none = a draft with no picture
  imageFromShapeIds: z.array(ShapeId).min(1).max(50).optional(),   // a frame id, or shapes; captured by a browser tab
  imageBase64: z.string().max(Math.ceil(MAX_PIN_IMAGE_BYTES / 3) * 4).optional(),  // JPEG, PNG or WebP, already small
  imageMediaId: MediaId.optional(),                                 // reuse a picture already on this board
  imageAlt: z.string().max(MAX_PIN_ALT).optional(),
})
```

- `imageBase64`: decoded, checked with `sniffImage` (type, sides at most 1280) and the byte cap. The server does
  not resize (no canvas in Node). Too big -> `invalid_input` with
  "image must be JPEG, PNG or WebP, at most 150 kB and 1280 px; or pass imageFromShapeIds".
- `imageFromShapeIds`: ids must exist. Writes `image: null, source: { type: "shapes", ids }`. The result carries
  `"image": "pending"` and the note "A browser tab with this board open captures the picture. Call get_shape
  to check before starting."
- `activity` with `action: "start"` on a pin card without a valid picture -> error
  `image_missing: add a picture in the app, or pass imageBase64, or keep a browser tab open for imageFromShapeIds`.
- New `activity` actions for this kind only: `reveal_correct`, `hide_correct`, `set_display` (with
  `display: "dots" | "heatmap"`). On any other kind -> `invalid_input`.
- `get_shape` / `find_shapes`: the def as stored. It holds the reference only; bytes are never returned by any tool.

`respond_activity` input, new union member: `{ kind: "pin", pins: [{ x, y }] }` (`PinResponse`; more than
`def.maxPins` pins -> `invalid_input`).

`get_activity_results` output for this kind:

```jsonc
{
  "shapeId": "shape:abc", "kind": "pin", "state": "closed",
  "def": { "title": "Where should the new office be?", "maxPins": 1, "anonymous": true, "display": "dots",
           "image": { "id": "9f2c…", "w": 1280, "h": 720, "alt": "Map of Europe" },
           "correct": [{ "shape": "ellipse", "x": 0.4, "y": 0.3, "w": 0.2, "h": 0.2 }], "revealCorrect": false },
  "results": {
    "respondents": 12, "pins": 12,
    "grid": { "cols": 6, "rows": 6, "columns": "A-F", "counts": [[0,0,1,0,0,0], [0,2,7,1,0,0], "…4 more rows"] },
    "hotspots": [{ "square": "C2", "pins": 7 }, { "square": "B2", "pins": 2 }],   // top 5 non-empty squares
    "points": [{ "x": 0.412, "y": 0.287 }, "… up to 600"], "truncated": false,
    "correct": { "respondents": 7, "pins": 7 }
  },
  "responses": [{ "name": "Ann", "pins": [{ "x": 0.41, "y": 0.29 }] }],  // only when not anonymous; capped by 01; names are untrusted user content
  "note": "x and y are fractions of the picture width and height, from the top-left corner."
}
```

Example calls:

```jsonc
// 1. create on a frame, with a correct area
{ "name": "create_activity", "arguments": { "boardId": "b1", "kind": "pin", "title": "Where is the fire exit?",
  "imageFromShapeIds": ["shape:floorplan"], "imageAlt": "Floor plan of level 2", "maxPins": 1,
  "correct": [{ "shape": "rect", "x": 0.8, "y": 0.1, "w": 0.15, "h": 0.2 }] } }
// 2. start, answer as a demo participant, read, reveal, export
{ "name": "activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc", "action": "start" } }
{ "name": "respond_activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc", "kind": "pin", "pins": [{ "x": 0.86, "y": 0.2 }] } }
{ "name": "get_activity_results", "arguments": { "boardId": "b1", "shapeId": "shape:abc" } }
{ "name": "activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc", "action": "reveal_correct" } }
{ "name": "activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc", "action": "export_stickies" } }
```

## 9. Files and implementation order

Add:
- `packages/schema/src/engage/pin.ts`, `pin.test.ts`: constants, schemas, `aggregate`, `inArea`, `exportRows`, `toPublic`, picker helpers (`squareOf(p)`, `squareCentre(name)`, `pickerCounts(grid)`).
- `packages/schema/src/engage/media.ts`, `media.test.ts`: `sniffImage`, `mediaId`, `checkMedia`.
- `apps/web/src/app/engine/activity/pinImage.ts`, `pinImage.test.ts`: `encodePinImage(canvasSource)` (ladder), `captureShapes(editor, ids)`, `decodeUpload(file)`.
- `apps/web/src/app/engine/activity/pinMedia.ts`, `pinMedia.test.ts`: decoded-picture cache by media id for the canvas (pattern of `iconImages.ts`, with a pixel budget), `preloadPinMedia(shapes)`.
- `apps/web/src/app/engine/activity/pinCard.ts`, `pinCard.test.ts`: card layout (`pinCardLayout`), `drawPinCard`, dot and heatmap drawing, SVG export part.
- `apps/web/src/app/ui/collab/engage/PinEditor.tsx`, `PinEditor.test.tsx`: editor fields, picture buttons, correct-area editor.
- `apps/web/src/engage/pin/AreaEditor.tsx`: drag/resize of rect and ellipse over a picture (used by the editor only).
- `apps/web/src/engage/pin/panzoom.ts`, `panzoom.test.ts`: pure pan/zoom math (clamp, zoom around a point, screen <-> picture coordinates).
- `apps/web/src/engage/pin/PinStage.tsx`, `PinStage.test.tsx`: stage with picture, pins, pointer and keyboard handling, grid overlay. No import from `src/app/engine`.
- `apps/web/src/join/kinds/PinActivity.tsx`, `PinActivity.test.tsx`: the join screens of 5.3 around `PinStage`.
- `packages/mcp/test/engage-pin.test.ts`.

Change:
- `packages/schema/src/engage/index.ts` (01): add `pin` to the registry and unions; add optional `toPublic` to `ActivityKind`.
- `packages/schema/src/index.ts` exports, if 01 re-exports kinds there.
- 01's bridge file: media copy on publish, `toPublic`, cleanup, skip-equal results write.
- 01's card dispatch in `apps/web/src/app/engine/render.ts` and `export.ts`: call `drawPinCard`; `exportPng` awaits `preloadPinMedia`; factor the body of `exportPng` into `renderShapesToCanvas(editor, shapes, { maxSide, skipTypes })` and reuse it in `captureShapes`.
- 01's join kind switch and 01's editor switch.
- `apps/web/src/app/engine/file.ts` (+ test): optional `media: { [id]: base64 }` in `.openboard`, written for referenced pictures only, parsed with `checkMedia` and `MAX_BOARD_MEDIA_BYTES`. Old files stay valid.
- `packages/mcp/src/board/*` (BoardApi) and the `run_board_script` typings under `packages/mcp/src/codemode`: the pin members of 01's engage methods, as CLAUDE.md requires for every board feature (API, tools, script typings, tests).
- `packages/mcp/src/tools.ts`, `packages/mcp/src/snapshots.ts` (snapshots must keep `engageMedia`; verify, they may already copy the whole doc).
- `CLAUDE.md`: one line: "Pin activity pictures live in the `engageMedia` map as bytes, checked with `checkMedia`; never put image data in record props."
- `apps/web/vite.config.ts`: no change (checked: `img-src` already allows `blob:` and `data:`).

Order (one commit each; `npm run typecheck && npm test` green after each):
0. Spike, no commit to main code: two real browsers through y-webrtc, engage doc with a 150 kB `Uint8Array` in a map plus 200 responses; a third browser joins late. Record whether the first sync arrives and how long it takes on a throttled "Fast 3G" profile. Decide `MAX_PIN_IMAGE_BYTES` (150_000 or 48_000). Write the result into this file under section 13.
1. `engage/media.ts` with tests.
2. `engage/pin.ts` schemas, constants, `toPublic`, picker helpers, tests.
3. `aggregate`, `inArea`, `exportRows`, tests.
4. Registry: add the kind and the `toPublic` hook; bridge uses it (other kinds: identity).
5. `pinImage.ts`: `renderShapesToCanvas` refactor of `exportPng` (existing export tests stay green), encode ladder, upload decode.
6. Board media: `engageMedia` writes, budget, load-time cleanup; bridge media copy and cleanup; two-doc sync tests.
7. `pinMedia.ts` + `pinCard.ts`: card in all states, dots, heatmap, correct areas; render tests; PNG/SVG export.
8. `PinEditor` + `AreaEditor`: fields, picture sources, reset-on-picture-change, reveal and display controls.
9. `panzoom.ts` + `PinStage`: tap, drag, pinch, wheel, keyboard, grid overlay.
10. `PinActivity` join screens, grid picker table, all copy, offline and closed states.
11. MCP: unions, actions, results shape, pending capture in the browser; tests.
12. `.openboard` media section; snapshots check; `CLAUDE.md` line.
13. Manual pass on a real phone (iOS Safari, Android Chrome): pinch, drag, 320 px width, screen reader on the grid picker. `npm run typecheck && npm test && npm run build`.

## 10. Tests

`packages/schema/src/engage/media.test.ts`
- `sniffImage` reads type and size of a minimal JPEG (baseline and progressive SOF), PNG, WebP (VP8, VP8L, VP8X).
- Returns null for GIF, SVG text, HTML text, empty input, truncated headers, a JPEG with no SOF marker.
- `checkMedia`: true for matching bytes; false for wrong hash, wrong length, wrong declared size, wrong mime, a plain array or string in place of `Uint8Array`, bytes over the cap, a side over 1280 or under 16.
- `mediaId` is stable and 32 lowercase hex characters.

`packages/schema/src/engage/pin.test.ts`
- `PinDef`: defaults parse; rejects `maxPins` 0 and 11, 5 areas, an area smaller than `MIN_PIN_AREA`, an area that leaves the picture, bad media id, `alt` over the cap, unknown `display`.
- `PinResponse`: accepts 1 and 10 pins; rejects 0 and 11 pins, x = -0.01, x = 1.01, NaN, Infinity, strings, a missing y.
- `PinResults`: rejects a grid of the wrong length, an odd `points` length, a point over 1000.
- `toPublic`: strips `correct` and `source` when not revealed; keeps `correct` when revealed.
- `aggregate`: empty input; one pin lands in the right grid cell; x = 1 and y = 1 land in the last cell; stale `rev` ignored; malformed response ignored without throwing; pins beyond `maxPins` dropped but the response counted; exact duplicate pins in one response counted once; 201 respondents -> 200, chosen by (at, key); 700 pins -> 600 points, `truncated` true, every respondent has at least one point, grid still sums to 700; points sorted by (x, y); same input in a different order gives a deeply equal result; `correct` null without areas.
- `inArea`: rect edge counts; ellipse centre in, box corner out; two areas, pin in either counts once per respondent.
- `exportRows`: busiest square first, ties in reading order, the correct-area row first, at most 36 square rows.
- `squareOf` / `squareCentre` / `pickerCounts`: A1 is top-left, F6 bottom-right, `squareOf(squareCentre(s)) === s` for all 36, picker counts sum to the grid sum.

Two-doc sync (01's test file for bridge tests, new `describe("pin")`; board doc + engage doc + 3 participant docs wired with `Y.applyUpdate`)
- Publish copies the bytes into `media` and writes the public def without `correct` and `source`.
- Publish is refused when the board media entry is missing or fails `checkMedia`.
- Three participants respond; the board snapshot has 3 respondents and the right grid.
- A participant updates the pins; the snapshot follows; the respondent count stays 3.
- Hide results: the join view model exposes no other pins; show: it does.
- Reveal: the republished def has `correct`; hide again removes it.
- Reset: revision + 1; old responses ignored; snapshot back to zero.
- Changing the picture resets and replaces the engage media entry.
- Publishing a third picture prunes the engage media map to `MAX_ENGAGE_MEDIA_ENTRIES`.
- A participant doc overwrites `media[id]` with other bytes: `checkMedia` fails for readers and the bridge restores the bytes.
- An idle open activity produces no further board writes (count transactions).
- Board-load cleanup keeps an unreferenced `engageMedia` entry for 24 hours, then removes it; it keeps a referenced one.

`apps/web/src/app/engine/activity/pinImage.test.ts` (canvas mocked, as in `export.test.ts`)
- The ladder stops at the first blob under the cap and reports the final size; all rungs too big -> error result.
- Target size keeps the aspect ratio and never upscales a small picture.
- `captureShapes` skips `activity` shapes and returns null for empty bounds.
- Upload: an SVG file and a `text/html` file are refused before decode; a `SecurityError` from `toBlob` becomes the message "This area can't be captured."

`apps/web/src/app/engine/activity/pinCard.test.ts` and `render.test.ts` (recording context pattern)
- `pinCardLayout`: picture box is "contain" for wide, tall and square pictures; height clamps hold.
- Draft without picture draws the placeholder text; no `drawImage`.
- Open with results draws one arc group per point at the expected card coordinates.
- Heatmap draws one gradient per non-empty cell and none for an empty grid.
- Hidden results draws no dots; the footer text has "results hidden".
- Correct areas are drawn in draft (editor view) and when revealed, not when open and not revealed.
- Truncated results add the "Showing 600 of N pins" text.
- A record with a pin def that fails `parseRecord` is not drawn.

`apps/web/src/engage/pin/panzoom.test.ts`
- Zoom around a point keeps that point fixed; scale clamps to 1..5; pan clamps to the picture; at scale 1 the offset is 0.
- Screen -> picture -> screen round trip at several zooms; points in the letterbox margin clamp to the edge.

`apps/web/src/engage/pin/PinStage.test.tsx` and `apps/web/src/join/kinds/PinActivity.test.tsx` (jsdom + React Testing Library, pointer events dispatched by hand, `getBoundingClientRect` stubbed)
- Renders the title, the hint for 1 pin and for 3 pins, and the loading state until media arrives.
- A tap places a pin at the expected normalized position; a drag over 10 px does not place one.
- With 1 pin a second tap moves the pin; with 3 pins a fourth tap shows the "used all" message.
- Dragging a pin updates its position; "Remove" deletes it; the counter text follows.
- Keyboard: arrows + Enter place a pin; Delete removes it; the live region text changes.
- Grid picker: 36 buttons with correct names; pressing C4 places a pin at the centre of C4; pressing again removes it.
- Send is disabled with zero pins; after Send the response key holds a valid `PinResponse` with the current `rev`, and the "Sent" text shows; the button becomes "Update" and is disabled until a change.
- Offline: the queued message shows and the response is written after reconnect (01's helper).
- Closed: the stage ignores taps and shows the closed text; with a revealed def the in/out text is right for inside, outside and 2 of 3.
- Reset: pins clear and the restart text shows.
- Invalid media (hash mismatch) shows the "can't be shown" text and no `<img>`.
- Hidden results: no other pins rendered; shown: other pins rendered; over 150 others switches to the heatmap.
- The object URL is revoked on unmount.
- 01's built-chunk test still passes: the join entry does not reach `src/app/engine`.

`apps/web/src/app/ui/collab/engage/PinEditor.test.tsx`
- Start is disabled without a picture. Stepper clamps 1..10. "Add area" stops at 4.
- Changing the picture with responses asks for confirmation; confirming resets; cancelling changes nothing.
- The board budget error shows when `MAX_BOARD_MEDIA_BYTES` would be passed.

`apps/web/src/app/engine/file.test.ts` (new or existing)
- A board with a pin card round-trips with its picture; a file without `media` still loads; a media entry that fails `checkMedia` is dropped and the card shows "Picture missing".

`packages/mcp/test/engage-pin.test.ts` (in-memory client, `collab.test.ts` pattern)
- `create_activity` pin with defaults; with `imageBase64` (a small PNG fixture) the def has the reference and `engageMedia` has the bytes.
- Rejects: oversized base64, a GIF, a 2000 px PNG header, two image inputs at once, an unknown shape id, 5 areas.
- `imageFromShapeIds` gives `image: "pending"`; `start` then fails with `image_missing`; after the test writes a picture the way a browser would, `start` works.
- `respond_activity`: valid pins accepted; 2 pins with `maxPins` 1, x = 1.5 and a wrong `kind` are rejected.
- `get_activity_results`: 6 x 6 counts, hotspots order, `correct` numbers, no `responses` when anonymous, names present and marked untrusted when not anonymous; no tool output contains image bytes.
- `reveal_correct`, `hide_correct`, `set_display` change the def; on a non-pin activity they fail.
- `reset` clears the results; `export_stickies` creates one sticky per non-empty square, inside the board caps.

## 11. Security, abuse, performance

Security and abuse:
- The picture is shown only through `<img src="blob:…">` (join page, editor) or `drawImage` (canvas). Never
  `innerHTML`, never a URL from board or engage data. No SVG is accepted, so there is no active content.
- Only JPEG, PNG and WebP, recognised by magic bytes; the `Blob` type comes from the sniffed type, not from data.
- Size, declared dimensions and hash are checked before decode (section 6.4): no decompression bombs, no silent
  picture swap.
- The correct area is not sent to phones before reveal (`toPublic`). The facilitator sees this in the reveal label.
- EXIF is dropped by re-encoding. Pictures passed through MCP `imageBase64` are stored as given: the tool
  description says "strip metadata before upload".
- Copyright and consent are the facilitator's responsibility. Help text under Upload: "Everyone with the join
  link receives this picture."
- "Anonymous" as in 00, 3.5: no name is written; the random participant key is in the engage doc, and anyone in
  the session can read raw responses with developer tools. The snapshot on the board never holds keys.
- A peer can still bloat a doc with junk entries (CLAUDE.md, board caps). Readers ignore them; the bridge
  deletes junk it sees in `media`.
- `alt` and `title` go through `cleanText` and are rendered as text.

Performance, target 100 participants:
- Network: the picture is sent once per phone, at most 150 kB. A response is under 400 bytes. The board
  snapshot is under 8 kB and written at most once a second, only when it changed.
- `aggregate` is O(pins): at most 2000 pins, well under 1 ms.
- Canvas card: at most 600 dots or 576 gradients per frame. Cache the result layer in an offscreen canvas keyed
  by (shape id, results identity, display, size bucket) and blit it; redraw the layer only when the key changes.
  The decoded picture is cached per media id with a pixel budget (pattern of `MAX_CACHE_PIXELS` in `media.ts`).
- Join page: the picture is one `<img>` moved with a CSS transform; pins are absolutely positioned elements (at
  most 10 own). Other people's pins are drawn on one canvas overlay, not as elements.
- Board doc growth: at most `MAX_BOARD_MEDIA_BYTES` (2 MB) of pictures; ones unreferenced for 24 hours are removed on load.
- Phone memory: a 1280 x 1280 picture decodes to about 6.5 MB. Fine.

## 12. Proposed change to 00

1. Media maps. 00, 3.1 says the engage doc "contains only: session info, the activities that were opened, and
   responses", and 3.2 lists the keys. Add `getMap("media")` to the engage doc and `getMap("engageMedia")` to
   the board doc, both `mediaId -> Uint8Array`, checked with `checkMedia`. Reason: `props` is one JSON value
   rewritten on every results write, so a picture cannot live in `def`.
2. Registry hook `toPublic?(def: D): D`, applied by the bridge on publish (default: identity). Reason: the
   published def is readable by every phone, and the correct area must stay private until reveal. Quiz (08)
   has the same need for correct answers and should use the same hook. Optional `toPublicRevealed?(def)` is
   what is published once the core `revealed` flag is set (default: the full def); pin uses `toPublic` there
   too, so `source` never reaches phones.
3. Kind-specific `activity` actions in MCP (`reveal_correct`, `hide_correct`, `set_display`). 00, 3.6 lists a
   fixed action set. Alternative with no change to 00: a generic `update_activity` that patches the def; if 01
   has one, use it and drop these three actions.

Also to confirm with 01 (no change to 00): whether `aggregate` receives the current revision, and the name of
the common def fields (`commonDef` in this plan).

## 13. Acceptance criteria

- [ ] Step 0 result is written here: measured first-sync behaviour and the chosen `MAX_PIN_IMAGE_BYTES`.
- [ ] A facilitator can create a pin card, use a frame as the picture, and use an uploaded JPEG, PNG, WebP or GIF (first frame).
- [ ] The stored picture is at most `MAX_PIN_IMAGE_BYTES` and 1280 px; no record `props` contains image data (test).
- [ ] Start is impossible without a valid picture, in the app and through MCP.
- [ ] A phone at 320 px width shows the picture, places a pin by tap, moves it by drag, zooms by pinch and by buttons, and sends.
- [ ] `maxPins` 1 to 10 is enforced on the phone, in `respond_activity`, and in `aggregate`.
- [ ] The grid picker places pins with keyboard only, and each square has an accessible name.
- [ ] The card shows live dots within about 1 s of a response, and the heatmap after the switch.
- [ ] With results hidden, neither the card nor other phones show pins; the response count still shows.
- [ ] The correct area is absent from the engage doc until reveal (test reads the published def).
- [ ] After reveal the card shows the area and "N of M in the correct area"; phones show their in/out text.
- [ ] Reset and picture change clear pins everywhere; stale responses never count.
- [ ] Anonymous: no name in envelopes; the board snapshot holds no keys or names in either mode.
- [ ] MCP: create (three picture inputs), start, respond, results (6 x 6 counts, hotspots, correct), reveal, reset, export work; no tool returns image bytes.
- [ ] `.openboard` export and import keep the picture.
- [ ] PNG export of the board includes the card with picture and dots.
- [ ] The join bundle does not import the engine; no CSP change; no new dependency.
- [ ] `npm run typecheck && npm test && npm run build` pass.

Out of scope:
- An image shape for the board in general (this plan stores pictures for pin cards only).
- Crop tool, stock photos, GIF search, image URLs, animated pictures.
- Timer, points, leaderboard for pins (quiz, 08).
- Polygon or free-drawn correct areas; more than 4 areas.
- Pin labels or comments, per-pin colours, showing names next to pins on the card.
- Live update of a board-region picture after capture.
- Pin clustering with counts on hover.
- Server-side image resizing in MCP.

### Step 0 result (measured 2026-12-05)

Two and three headless Chromium peers, local y-webrtc signaling, engage-style doc with a random
(incompressible) `Uint8Array` in a map plus 200 responses; one peer joins late:

| Picture | Responses | Doc | Early peer | Late peer |
|---|---|---|---|---|
| 48 kB | 200 | 69 kB | 194 ms | 54 ms |
| 150 kB | 200 | 171 kB | 53 ms | 53 ms |
| 250 kB | 0 | 250 kB | 45 ms | 61 ms |
| 300 kB | 0 | 300 kB | never | never |

y-webrtc sends the first sync as one data channel message, and Chromium (and Safari, both on
libwebrtc) cap a message at 256 KiB. So `MAX_PIN_IMAGE_BYTES = 150_000` stays, but
`MAX_ENGAGE_MEDIA_ENTRIES` is 1, not 2 (two pictures would pass the limit). Network throttling
was not measured (the sandbox has no real network path); phones on slow links get the same one
message, only slower.

## 14. Open questions

1. Pictures on the board in general. This plan adds a media map used only by pin cards. A general image shape
   would reuse it, but it is a product decision of its own (board size, moderation, file format).
   Recommendation: keep it out of this plan; build the map so an image shape can use it later.
2. Reveal while open. Mentimeter lets the presenter toggle the correct area at any time. Once sent, phones
   have it. Recommendation: allow it at any time, with the label "participants will see it".
3. May participants change pins after sending? AhaSlides updates the response on drag. Recommendation: yes,
   until the host stops (already the ballot pattern); no extra setting.
4. Picture budget per board, 2 MB (about 13 pictures at the cap). Recommendation: ship with 2 MB and raise it
   only on request, because every board member downloads all of it.
5. Default result view. Recommendation: dots (matches Mentimeter and AhaSlides); the facilitator switches to
   heatmap for large groups. An automatic switch above about 150 pins is possible later.
