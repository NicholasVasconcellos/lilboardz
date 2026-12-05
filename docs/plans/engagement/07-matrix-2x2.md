# 07: 2x2 matrix activity (`kind: "matrix"`)

Status: plan only. Builds on `00-architecture.md` (binding) and `01-engage-core-and-join.md` (written in parallel).
Where this plan needs something from 01 that 00 does not spell out, it is listed in section 0. Check that list
against the merged 01 before starting; adapt names, not behavior.

## 0. Assumptions about 01, and proposed changes to 00

Assumed from 01 (rename to whatever 01 actually ships):

| Name used here | What it is |
|---|---|
| `ActivityBase` | zod fragment with the common def fields: `title`, `anonymous` (default true), `presenterCanAnswer` (default false) |
| `MAX_ACTIVITY_TITLE` | cap for `title` (assumed 200) |
| `registerKind(entry)` / `KINDS` | the registry in `packages/schema/src/engage/index.ts` |
| `EngageDoc.responsesOf(activityId)` | reads the `responses` map for one activity and returns `{ key, env }[]` already filtered: valid envelope, `env.rev === activity.revision`, one entry per participant key, at most `MAX_RESPONDENTS` (first by key, code point order), `env.data` parsed by the kind's `response` schema |
| `EngageDoc.respond(activityId, key, data, who?)` | writes one envelope under `${activityId}|${key}`; throws when the activity is not open |
| Kind UI registry in the web app | per kind: `Editor` (facilitator form), `Respond` (participant form, also used for "presenter can answer"), `Results` (DOM results for the join page), `drawCard(ctx, shape, env, ui)` + `cardHit(shape, point)` (canvas card body and hover target) |
| Bridge | calls `aggregate()` at most once per second while open and once on close, and writes only when the new snapshot differs from the stored one (deep compare) |

### Proposed change to 00

1. **Positioned export.** `exportRows()` returns only `{ text, color }`, which 01 lays out as a plain sticky grid.
   The matrix export must place stickies at their average position inside a 2x2 frame. Add an optional
   registry member, used by both the web export and the MCP `activity` `export_stickies` action:

   ```ts
   /** Optional. Records to create, in page px relative to the export origin (top left of the new frame). */
   exportPlan?(def: D, results: S): ExportPlan;
   interface ExportPlan {
     frame: { w: number; h: number; name: string };
     shapes: Array<
       | { type: "sticky"; x: number; y: number; props: { w: number; h: number; text: string; color: Color; size: "s" | "m" } }
       | { type: "text"; x: number; y: number; props: { w: number; text: string; color: Color; size: "s" | "m"; align: "start" | "middle" | "end" } }
       | { type: "arrow"; x: number; y: number; props: { start: Point; end: Point; dash: "solid" | "dashed"; color: Color; arrowheadEnd: "none" | "arrow" } }
     >;
   }
   ```

   Kinds without `exportPlan` keep the `exportRows` grid. If the owner of 01 rejects this, fall back to a
   `kind === "matrix"` branch in 01's export function and in the MCP action, both calling `matrixExportPlan()`
   from `packages/schema/src/engage/matrix.ts`. Behavior is the same either way.
2. **Stale `rev` and `aggregate()`.** `aggregate(def, responses)` gets no revision, so it cannot drop stale
   responses itself. Clarify in 00 that the reader (`responsesOf`) filters by `rev`, duplicates and the respondent
   cap, and `aggregate()` only sees current responses. This plan tests stale `rev` in the two-doc test.
3. **CSV.** Optional `csvRows?(def, results): string[][]` (first row = header). Without it 01 falls back to
   `exportRows` text. Matrix needs columns (section 4.6).

## 1. Summary and user stories

Participants place up to 10 items on two axes (for example effort and impact). The board shows each item at the
group's average position on a 2x2 grid, live. Optional spread: hover an item to see individual placements.

- **Facilitator**: "I add a 2x2 matrix card, pick the Prioritization preset, type 6 feature ideas, press Start.
  People answer on their phones. I watch dots settle, hover one to see how split the room is, stop the activity
  and export it as stickies in a 2x2 frame to keep working on the board."
- **Participant (phone)**: "I scan the QR code, see one item at a time, drag a dot on a small grid (or use two
  sliders), review all my placements and send them. I can change my answer until the host stops."
- **Board viewer** (board member who is not facilitating): "I see the card update live and can hover items. After
  the session ends the last results stay on the card."
- **AI agent (MCP)**: "I create a matrix with items and a preset, start it, optionally answer as a participant for
  a demo, read average positions and quadrant per item, and export to stickies."

## 2. Research

Sources:
- Miro Engage activities (2x2 matrix, common controls, limits): https://help.miro.com/hc/en-us/articles/31128769674130-Engage-activities
- Mentimeter 2 by 2 grid: https://help.mentimeter.com/en/articles/410474-2-by-2-grid
- Mentimeter option limits: https://help.mentimeter.com/en/articles/465574-why-can-t-i-add-more-options
- Mentimeter voting on scales/grid (drag pointer, skip per item): https://help.mentimeter.com/how-to-vote/rating-items-or-allocating-points
- Mentimeter custom grid background: https://help.mentimeter.com/en/articles/410490-create-your-custom-2-by-2-grid-background
- AhaSlides 2x2 matrix slide: https://docs.ahaslides.com/using-slide-types/using-the-2x2-matrix-slide

Slido, Wooclap and Poll Everywhere have no 2x2 question type in their help centers (searched; nothing found), so
they are not compared.

| | Miro Engage | Mentimeter | AhaSlides |
|---|---|---|---|
| Items | up to 10 | up to 10 | 1 to 8, 150 chars each |
| Axes | presets: Prioritization (default), Eisenhower, Risk, Alignment, Investment, Custom | free axis names, editable range | X/Y labels, 30 chars, default Effort / Impact |
| Input | two sliders per item | drag a pointer per dimension, Skip per item | all items in one scrolling list, two sliders 0 to 10 starting in the middle |
| Results | item at group average | weighted average; each new answer animates in | one colored dot per item at the average, color legend, response count |
| Spread | hover an item: up to 50 voter avatars | hover a circle: individual coordinates; off for 50+ audiences | hover a dot or legend entry: each placement |
| Settings | anonymous, hide incoming answers, presenter can answer | skip per item | "Must rate all items" (default on) |
| Submit | not documented | not documented | one submit per device |
| Export | sticky notes or table | Excel (paid) | Excel |

The Miro help page does not document quadrant labels or the exact axis names of each preset. Our preset names and
quadrant labels below are our own wording.

What we copy:
- 10 items max, 6 axis presets with a custom option, two sliders per item, average position, spread on hover capped
  at 50, anonymous / hide results / presenter can answer.
- Mentimeter's skip per item, as a setting (`requireAll`, default off).
- AhaSlides' color + legend, plus a number on each dot so color is not the only cue.
- Response count on the card.

What we add:
- A draggable dot on a mini grid on the phone (faster than two sliders), with the sliders kept as the accessible
  control. Both stay in sync.
- Editable quadrant labels per preset.
- Change your answer while the activity is open.
- Export to stickies positioned inside a 2x2 frame (the competitor exports a flat list).

What we skip, and why:
- Custom background image for the grid (Mentimeter): needs image upload/storage; we are static hosting only.
- Editable numeric range: we store 0 to 100 and show only the axis end labels, so a range adds nothing.
- Voter avatars: no accounts. Named mode shows names instead.
- One submit per device: P2P cannot enforce it; one response per participant key, replaceable while open.
- Table export: CSV download covers it.

## 3. UX spec

All copy below is final unless the product owner changes it. Never the word "miro" in copy, ids or file names.

### 3.1 Facilitator: create and edit

Entry point: 01's "Engage" menu > "2x2 matrix". Creates an `activity` shape in draft with `matrixDefaults()`.

Card default size: `w = 520`, `h = 600` page px. Min size 360 x 420 (01's resize rules).

Editor fields (01's editor panel, our `MatrixEditor` form):

| Field | Control | Default | Limits / validation |
|---|---|---|---|
| Question | text input | "Where does each item belong?" | 1 to `MAX_ACTIVITY_TITLE` chars after `cleanText`; empty: "Add a question" |
| Axes | select: Prioritization, Urgent / important, Risk, Alignment, Investment, Custom | Prioritization | choosing a preset overwrites axis names, end labels and quadrant labels (confirm first if any of them was edited: "Replace your axis and quadrant labels?") |
| X axis name, low end, high end | 3 text inputs | from preset | name 1 to 30 chars, ends 0 to 20 chars |
| Y axis name, low end, high end | 3 text inputs | from preset | same |
| Quadrant labels | 4 text inputs laid out as a 2x2 grid (top left, top right, bottom left, bottom right) | from preset | 0 to 30 chars each; empty = no label drawn |
| Items | list of text inputs, "+ Add item", remove (x), drag handle and Move up / Move down buttons | 2 empty rows | 1 to 10 non-empty items, 1 to 80 chars; empty rows are dropped on save; at 10: button disabled, hint "10 items is the limit"; no items: "Add at least one item" |
| Item color | swatch per item | cycles `MATRIX_ITEM_COLORS` | from `COLORS` |
| Show individual answers | toggle | on | help: "Hover an item to see where each person placed it (up to 50)." |
| Everyone must place every item | toggle | off | help: "When off, people can skip items." |
| Anonymous | toggle (01) | on | 01's help text about the random key (00, 3.5) |
| Presenter can answer | toggle (01) | off | |

Editing any axis or quadrant text sets the select to "Custom" (`def.preset = "custom"`); the texts stay.

Presets (stored resolved in the def; the table lives in `MATRIX_PRESET_TABLE`):

| Preset id | X axis (low to high) | Y axis (low to high) | Top left | Top right | Bottom left | Bottom right |
|---|---|---|---|---|---|---|
| `prioritization` | Effort (Low, High) | Impact (Low, High) | Quick wins | Big bets | Fill-ins | Time sinks |
| `urgent-important` | Urgency (Not urgent, Urgent) | Importance (Not important, Important) | Schedule | Do first | Drop | Delegate |
| `risk` | Likelihood (Unlikely, Likely) | Impact (Minor, Severe) | Have a plan | Act now | Accept | Monitor |
| `alignment` | Agreement (Divided, Aligned) | Importance (Low, High) | Discuss first | Commit | Park | Easy yes |
| `investment` | Cost (Low, High) | Value (Low, High) | Bargains | Strategic bets | Nice to have | Avoid |
| `custom` | X axis (Low, High) | Y axis (Low, High) | (empty) | (empty) | (empty) | (empty) |

Editing after answers exist (activity stopped, or open if 01 allows edits while open):
- Item ids are stable. Renaming or reordering keeps answers. Removing an item drops its placements from results.
  A new item has no placements; participants who already sent see "1 new item to place" (3.3).
- Changing axis names or the preset keeps answers. The editor shows: "People answered with the old axes. Reset to
  clear their answers."

### 3.2 Card on the canvas

Drawn on the canvas by `drawMatrixCard` (pure layout in `matrixCardLayout`). Layout, top to bottom:

1. Header (01): kind label "2x2 matrix", status chip, question (max 2 lines, ellipsis).
2. Plot: a square, side = `min(w - 96, h - header - legend - footer)`, centered. Border 1 px `FRAME_BORDER`,
   dashed mid lines at 50, quadrant labels in the four corners (12 px, 55% opacity `INK`, max 2 lines, clipped to
   their quadrant), X axis name centered under the plot with low/high labels at the ends, Y axis name rotated
   -90 degrees left of the plot with low at the bottom and high at the top.
3. Legend: numbered rows "1 Dark mode", two columns when `w >= 480`, each with the item color swatch. Rows past
   the available height are cut with "+3 more".
4. Footer (01): "12 answers" and 01's controls.

Item marker: circle radius 13 px in the item's `PALETTE` color, 2 px outline in the card background color, the
item number (1 to 10) centered in a text color from `readableOn()`. Number + legend means color is never the only
cue. Markers at the same spot fan out on a circle of radius 10 px (deterministic by item index) so none is hidden.

Position mapping: `px = plot.x + x / 100 * side`, `py = plot.y + (1 - y / 100) * side` (y grows upward).

States:

| State | Card shows |
|---|---|
| Draft | chip "Draft"; empty plot with axes and quadrant labels; legend; footer "Press Start to collect answers" |
| Open, 0 answers | chip "Live"; empty plot; footer "Waiting for answers" |
| Open, answers | markers at averages; markers tween to new positions over 300 ms (no tween when `prefers-reduced-motion`, when `env.animate === false`, or in exports); footer "12 answers" |
| Hidden (open or closed) | plot area covered by a flat panel in `FRAME_BG` with "Results hidden" and the answer count; no markers, no legend numbers on the plot; legend stays |
| Closed | chip "Closed"; final markers; footer "12 answers" |
| Reset | same as Open/Closed with 0 answers; 01's toast "Answers cleared" |
| Invalid/unknown def | 01's fallback card (never throws) |

Spread (only when `def.showSpread` and results are not hidden):
- Hover a marker or a legend row: that item is "focused". Other markers drop to 35% opacity. The focused item's
  individual placements are drawn as dots of radius 4 px at 70% opacity in the item color (up to 50), under the
  marker. A tooltip (01's canvas tooltip, text only) reads
  `3. Dark mode · Effort 62 · Impact 80 · 12 answers`, and when more than 50 people placed the item,
  ` · showing 50`.
- Named activity (`anonymous: false`): hovering a single small dot shows that person's name in the tooltip.
- No hover (touch, keyboard): with the card selected, tapping a legend row or pressing `1` to `9` / `0` pins the
  focus on that item; tapping again or `Escape` clears it. Focus state is local UI state, never synced.
- `showSpread` off: no dots, the tooltip still shows the averages.

Screen reader: the card's accessible description (01's hidden DOM mirror for activity cards, or the shape's
`aria-label` if 01 uses that) is built by `matrixSummary(def, results)`:
"2x2 matrix: Where does each item belong? 12 answers. 1, Dark mode: Effort 62 of 100, Impact 80 of 100, Quick
wins. 2, ..." Hidden: "Results hidden. 12 answers."

Theming: only theme tokens: `ACTIVE_THEME`, `INK`, `FRAME_BG`, `FRAME_BORDER`, `PALETTE`, `FONT_FAMILY`, `font()`
from `engine/theme.ts`, and 01's card surface. No hard-coded colors. A test draws the card under every theme in
`THEMES` and checks it does not throw and uses the theme's ink color for the axis names.

Presenter can answer: 01 shows "Answer" on the open card; it opens our `MatrixRespond` in 01's popover, same
component as on the phone.

### 3.3 Participant: join page

Component `MatrixRespond` (DOM, React). One item per screen, then a review screen. Works at 320 px wide; every
control at least 44 x 44 px; no hover-only UI.

**Screen A: place an item** (repeated per item)

- Top: question (h1, max 3 lines), progress "Item 2 of 6" plus a progress bar (`role="progressbar"`).
- Item text large (h2) with its number and color chip.
- Mini grid: square, side `min(viewport width - 32, 320)` px. Shows mid lines, quadrant labels (11 px, hidden
  under 300 px side), axis names on the bottom and left edges with low/high end labels. One dot, radius 14 px
  (hit area 44 px).
  - Not placed yet: dot is hollow at the center, hint under the grid: "Drag the dot, tap the grid, or use the
    sliders."
  - Tap on the grid: dot jumps there. Drag: follows the pointer (pointer events, pointer capture,
    `touch-action: none` on the grid so the page does not scroll while dragging). Values clamp to 0..100 and round
    to integers.
  - The grid itself is `aria-hidden="true"`; the sliders are the accessible control.
- Two native sliders (`<input type="range" min="0" max="100" step="1">`), each with a visible label (axis name)
  and end labels under the track:
  - `aria-label`: "Effort for Dark mode"; `aria-valuetext`: "62 of 100, between Low and High".
  - Keyboard: arrows 1, PageUp/PageDown 10, Home/End (native behavior).
  - Moving either slider places the item (the other axis stays at 50).
- "Keep in the middle" text button, shown only while not placed: places at 50, 50.
- Buttons: "Back" (hidden on the first item), "Skip" (hidden when `requireAll`, or once placed), "Next" (primary;
  disabled until placed; on the last item it reads "Review").
  - `requireAll` and not placed: Next disabled, hint "Place this item to continue."
- Focus moves to the item heading on every step (so screen readers announce the new item).

**Screen B: review**

- Heading "Check your answers". The grid with all placed items as numbered dots (read-only, `role="img"` with an
  `aria-label` listing items and values). Under it a list: number, text, "Effort 62 · Impact 80" or "Skipped".
  Each row is a button back to that item's screen A ("Edit Dark mode").
- Primary button "Send answers". Disabled when nothing is placed ("Place at least one item.") or when
  `requireAll` and something is missing ("2 items left to place.").
- After tap: button shows "Sending..." and is disabled for 1 s (also the minimum time between two sends).

**Screen C: sent**

- "Sent. Thanks!" and, while open: "You can change your answers until the host stops." with "Change my answers"
  (returns to B with the sent values).
- Results, when the activity's results are not hidden: `MatrixResults` (DOM/SVG built with React, no
  `innerHTML`): the grid with group averages as numbered dots, the participant's own placements as small rings
  labelled "You" in the list, legend with "avg Effort 62 · Impact 80 · 12 answers" per item, and a visually
  hidden table with the same numbers. Updates live. Individual dots of other people are not shown on phones.
- Results hidden: "The host will show the results."
- New item added by the host after sending: banner "1 new item to place" with button "Place it" (goes to that
  item's screen A, then B).

**Other states**

| Situation | Screen |
|---|---|
| Activity closed before sending | "This activity is closed." plus results when not hidden. Draft is kept until reset. |
| Closed after sending | Screen C without "Change my answers" |
| Host reset (revision changed) | Local draft and sent state for the old revision are dropped. If open: screen A, item 1, banner "The host cleared the answers. You can answer again." |
| Offline at send | 01's queue: "You're offline. Your answers will send when you're back online." Button reads "Queued". On reconnect the queued envelope is written if the activity is still open and the revision matches, else dropped with "This activity is closed." |
| Def invalid or kind unknown to this client | 01's "Update the page to take part" screen |
| Item list changed while answering | Placements are kept by item id; removed items vanish; if the current item was removed, go to the next one |
| Name required (activity not anonymous) | 01's name screen runs before screen A |

Draft persistence: `localStorage` key `lb-engage-draft:<engageId>:<activityId>:<revision>`, value
`{ places: [[itemId, x, y], ...] }`, validated with `MatrixResponse` on read (bad value = no draft). Removed on
reset and when the session ends.

Reduced motion: no dot tween, no progress animation. Colors come from 01's join-page CSS variables (light and
dark); item colors from the same palette map 01 uses for options.

## 4. Data model

File: `packages/schema/src/engage/matrix.ts`. Imports `zod`, `cleanText`, `Color`, `COLORS`, `ActivityBase`. No
`yjs`, no DOM.

### 4.1 Constants

```ts
export const MATRIX_MIN_ITEMS = 1;
export const MATRIX_MAX_ITEMS = 10;
export const MATRIX_MAX_ITEM_TEXT = 80;
export const MATRIX_MAX_AXIS_NAME = 30;
export const MATRIX_MAX_AXIS_END = 20;
export const MATRIX_MAX_QUADRANT = 30;
/** Positions are integers 0..MATRIX_SCALE on both axes. x: left to right. y: bottom to top. */
export const MATRIX_SCALE = 100;
export const MATRIX_MID = 50;
/** Individual placements kept per item in the results snapshot. */
export const MATRIX_MAX_SPREAD = 50;
/** Names kept in the snapshot (named activities only), cut to this many code points. */
export const MATRIX_MAX_WHO_NAME = 24;
export const MATRIX_PRESETS = ["prioritization", "urgent-important", "risk", "alignment", "investment", "custom"] as const;
export const MATRIX_ITEM_COLORS = ["blue", "orange", "green", "violet", "red", "light-blue", "pink", "light-green", "yellow", "grey"] as const;
/** Records created by one export: 1 frame + 4 lines + 2 axis names + 4 end labels + 4 quadrant labels + 10 stickies + 1 "Not placed" label. */
export const MATRIX_EXPORT_MAX_RECORDS = 26;
```

### 4.2 Definition

```ts
const ItemId = z.string().regex(/^[A-Za-z0-9]{4,12}$/);          // randomId(6) at creation
const label = (max: number) => z.string().max(max);               // already cleaned by matrixDefFrom()
const pos = z.number().int().min(0).max(MATRIX_SCALE);

export const MatrixAxis = z.object({
  name: z.string().min(1).max(MATRIX_MAX_AXIS_NAME),
  low: label(MATRIX_MAX_AXIS_END),
  high: label(MATRIX_MAX_AXIS_END),
});
export const MatrixItem = z.object({ id: ItemId, text: z.string().min(1).max(MATRIX_MAX_ITEM_TEXT), color: Color });

export const MatrixDef = z.object({
  kind: z.literal("matrix"),
  ...ActivityBase.shape,                       // title, anonymous, presenterCanAnswer
  preset: z.enum(MATRIX_PRESETS),
  x: MatrixAxis,
  y: MatrixAxis,
  /** tl = high y, low x. Empty string = no label. */
  quadrants: z.object({ tl: label(MATRIX_MAX_QUADRANT), tr: label(MATRIX_MAX_QUADRANT), bl: label(MATRIX_MAX_QUADRANT), br: label(MATRIX_MAX_QUADRANT) }),
  items: z.array(MatrixItem).min(MATRIX_MIN_ITEMS).max(MATRIX_MAX_ITEMS)
    .refine((a) => new Set(a.map((i) => i.id)).size === a.length, "duplicate item id"),
  showSpread: z.boolean(),
  requireAll: z.boolean(),
});
export type MatrixDef = z.infer<typeof MatrixDef>;
```

Helpers (pure, exported):
- `matrixDefaults(): MatrixDef`: prioritization preset, title "Where does each item belong?", items
  `[{ text: "Item 1" }, { text: "Item 2" }]` with fresh ids, `showSpread: true`, `requireAll: false`,
  `anonymous: true`, `presenterCanAnswer: false`.
- `matrixPreset(id): { x, y, quadrants }` from `MATRIX_PRESET_TABLE`.
- `matrixDefFrom(input): MatrixDef`: the one place that builds a def from loose input (editor form, MCP). Runs
  `cleanText` with the right cap on every string, drops empty items, assigns ids to items without one, assigns
  `MATRIX_ITEM_COLORS[i % 10]` to items without a color, fills axes/quadrants from `preset` when omitted, sets
  `preset: "custom"` when given axes or quadrants differ from the preset table, then `MatrixDef.parse`. Throws a
  plain `Error` with a short message for the editor/MCP ("a matrix needs 1 to 10 items").
- `matrixQuadrant(x, y): "tl" | "tr" | "bl" | "br"`: `x >= 50` is right, `y >= 50` is top.

### 4.3 Response (one participant)

```ts
export const MatrixResponse = z.object({
  /** [itemId, x, y]. An array, not a record: no object keys from participants. */
  places: z.array(z.tuple([ItemId, pos, pos])).min(1).max(MATRIX_MAX_ITEMS),
});
export type MatrixResponse = z.infer<typeof MatrixResponse>;
```

Stored as `data` in 01's `ResponseEnvelope` under `responses["${activityId}|${participantKey}"]` (one key per
participant, whole JSON value). Non-integers, out-of-range values, more than 10 entries or extra tuple members
fail the parse and the whole response is ignored. Unknown fields on the object are stripped by zod.

### 4.4 Results snapshot (written to `props.results` on the board)

```ts
const avg = z.number().min(0).max(MATRIX_SCALE);                  // rounded to 1 decimal
export const MatrixItemResult = z.object({
  id: ItemId,
  /** People who placed this item. */
  n: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** Mean position; null when n = 0. */
  x: avg.nullable(),
  y: avg.nullable(),
  /** Population standard deviation per axis, 1 decimal; 0 when n < 2. */
  sx: z.number().min(0).max(MATRIX_SCALE / 2),
  sy: z.number().min(0).max(MATRIX_SCALE / 2),
  /** Individual placements [x, y] or, in named activities, [x, y, whoIndex]. Only when def.showSpread. */
  dots: z.array(z.union([z.tuple([pos, pos]), z.tuple([pos, pos, z.number().int().min(0).max(MATRIX_MAX_SPREAD - 1)])]))
    .max(MATRIX_MAX_SPREAD).optional(),
});
export const MatrixResults = z.object({
  kind: z.literal("matrix"),
  /** People with at least one valid placement on a current item. */
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  items: z.array(MatrixItemResult).max(MATRIX_MAX_ITEMS),
  /** Names for whoIndex. Only when def.showSpread and not def.anonymous. */
  who: z.array(z.string().min(1).max(MATRIX_MAX_WHO_NAME)).max(MATRIX_MAX_SPREAD).optional(),
});
export type MatrixResults = z.infer<typeof MatrixResults>;
```

Size cap: worst case (10 items, 50 dots each with a who index, 50 names of 24 chars) is under 10 000 characters
of JSON; typical (30 people, anonymous, 6 items) about 1.5 KB. A schema test asserts
`JSON.stringify(worstCase).length < 10_000`.

`refine` on `MatrixResults`: every `whoIndex` is `< who.length`; when `who` is missing no dot has a third member.
Readers that get a snapshot failing the schema treat `results` as null (card shows 0 answers).

### 4.5 Y.Doc keys

Nothing new. Uses 00's layout as is:
- Board doc: `activity` shape record, `props.def: MatrixDef`, `props.results: MatrixResults | null`.
- Engage doc: `activities[activityId].def`, `responses["${activityId}|${participantKey}"]` (one key per
  participant; matrix does not use per-item keys).

### 4.6 Aggregation

```
aggregate(def, responses):                     // responses: already current rev, one per key, <= MAX_RESPONDENTS
  index = Map(def.items.map((it, i) => [it.id, i]))
  acc = def.items.map(() => ({ n: 0, sumX: 0, sumY: 0, sqX: 0, sqY: 0, dots: [] }))
  rows = [...responses].sort(by key, code point order)        // deterministic on every client
  who = []                                                     // names of the spread sample
  respondents = 0
  named = def.showSpread && !def.anonymous
  for { key, env } of rows:
    parsed = MatrixResponse.safeParse(env.data); if (!parsed.success) continue      // defensive re-validate
    seen = Set()
    mine = []                                                  // [itemIndex, x, y]
    for [id, x, y] of parsed.data.places:
      i = index.get(id)
      if (i === undefined || seen.has(i)) continue             // deleted item, or repeated id: first one wins
      seen.add(i); mine.push([i, x, y])
    if (mine.length === 0) continue                            // only deleted items: not a respondent
    respondents++
    inSample = respondents <= MATRIX_MAX_SPREAD                // same sample for every item
    w = -1
    if (named && inSample) { who.push(cleanText(env.name, MATRIX_MAX_WHO_NAME) || "Guest"); w = who.length - 1 }
    for [i, x, y] of mine:
      a = acc[i]; a.n++; a.sumX += x; a.sumY += y; a.sqX += x*x; a.sqY += y*y
      if (def.showSpread && inSample) a.dots.push(named ? [x, y, w] : [x, y])
  r1 = (v) => Math.round(v * 10) / 10
  items = def.items.map((it, i) => {
    a = acc[i]
    if (a.n === 0) return { id: it.id, n: 0, x: null, y: null, sx: 0, sy: 0, ...(def.showSpread ? { dots: [] } : {}) }
    mx = a.sumX / a.n; my = a.sumY / a.n
    out = { id: it.id, n: a.n, x: r1(mx), y: r1(my),
            sx: r1(Math.sqrt(Math.max(0, a.sqX / a.n - mx*mx))), sy: r1(Math.sqrt(Math.max(0, a.sqY / a.n - my*my))) }
    if (def.showSpread) out.dots = named ? a.dots : a.dots.sort((p, q) => p[0] - q[0] || p[1] - q[1])
    return out
  })
  return { kind: "matrix", respondents, items, ...(named ? { who } : {}) }
```

Edge cases, each with a unit test:
- **Stale rev, duplicates, respondent cap**: handled by `responsesOf` (section 0); `aggregate` is still safe when
  handed a duplicate key (rows are processed as given; the two-doc test covers the reader).
- **Malformed data**: skipped, never throws.
- **Deleted item**: its placements are ignored; a response that only has deleted items does not count as a
  respondent.
- **Repeated item id inside one response**: first entry wins.
- **Anonymous**: no `who`; dots have two members and are sorted by value per item, so the dot order cannot be
  used to link one person's placements across items. `env.name` is never read when `def.anonymous`.
- **Named**: dots carry a `who` index. `env.name` missing or empty after cleaning: "Guest".
- **More than 50 respondents**: averages and `n` use everyone (up to `MAX_RESPONDENTS`); dots and `who` only the
  first 50 by key order. Keys are random, so this is a stable random sample that does not depend on the
  client-controlled `at`.
- **`showSpread` off**: no `dots`, no `who`: nothing individual reaches the board doc.
- **Determinism**: same def and the same response set in any order give a deep-equal snapshot (required for the
  two-facilitator LWW case and for the bridge's "write only on change").
- **Averages** are means of integers, rounded to 1 decimal; standard deviation is the population form.

`exportRows(def, results)`: one row per item, in item order:
`{ text: "Dark mode: Quick wins (Effort 62, Impact 80, 12 answers)", color: item.color }`; with `n = 0`:
`"Dark mode: no answers"`. Quadrant label omitted when empty.

`csvRows(def, results)`: header `["item", "answers", "<x name>", "<y name>", "<x name> spread", "<y name> spread", "quadrant"]`,
one row per item. Cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` if 01's CSV writer does
not already do that (spreadsheet formula injection).

`matrixExportPlan(def, results)` (the `exportPlan` member), all numbers relative to the frame's top left:
- Frame `1200 x 1200`, name = `def.title` cut to 200. Plot square: `x 140, y 100, side 960`.
- Lines (arrows): plot mid vertical and mid horizontal, dashed, grey, no arrowheads; X axis along the plot bottom
  and Y axis along the plot left, solid, grey, `arrowheadEnd: "arrow"` pointing to the high end.
- Text: X axis name centered under the plot, Y axis name left of the plot at mid height (not rotated), low/high
  end labels at the axis ends, quadrant labels in the plot corners (16 px inset), all grey, size `s`. Empty labels
  create no record.
- One sticky per item with `n > 0`: `140 x 140`, size `s`, `color: item.color`, `text: item.text`, centered on the
  average: `cx = 140 + x / 100 * 960`, `cy = 100 + (1 - y / 100) * 960`, then the sticky box is clamped inside the
  plot. If a sticky's center is within 24 px of an earlier one, shift it by `+28, +28` per collision (item order,
  at most 9 shifts) so stacked items stay visible.
- Items with `n = 0`: a text "Not placed" at `x 140, y 1110` and those stickies in rows from `x 140, y 1150`,
  gap 12, 6 per row (second row at `y 1302`). Frame height becomes `1400` for up to 6 such items, `1560` for more.
- At most `MATRIX_EXPORT_MAX_RECORDS` records. All stickies and labels get `parentId` = the new frame.
- `results` null or `respondents === 0`: the plan still has the frame, axes and labels, and every item in the
  "Not placed" row.

## 5. Realtime sync

Who writes what:

| Client | Writes | When |
|---|---|---|
| Facilitator (board doc) | `props.def` | editor save (one undo step) |
| Bridge (engage doc) | `activities[id]` with `def` copy | Start; again on def change while open (01) |
| Participant (engage doc) | own key `${activityId}|${participantKey}`, whole envelope | "Send answers" only. Dragging and sliders write nothing to the doc. Min 1 s between sends. |
| Presenter answering | same as a participant, with the facilitator's engage participant key (01) | "Send answers" in the popover |
| Bridge (board doc) | `props.results` | at most 1 per second while open, once on close, only when changed |
| Join page | nothing else; computes its own results view with `aggregate()` from the engage doc | on `responses` map changes, at most 2 renders per second |

Conflict and edge cases:
- **Two facilitators bridging**: both compute the same snapshot (deterministic), last writer wins, no flicker.
- **Participant re-sends**: same key, whole value replaced; the snapshot moves by one person's delta.
- **Two tabs of one participant**: same key (shared `localStorage`), last send wins.
- **Def edited while open**: bridge republishes; clients keep placements by item id; aggregation drops placements
  for removed ids. No revision bump (only Reset bumps it).
- **Participant on an old def sends ids that were just removed**: ignored per entry, the rest counts.
- **Reset**: revision bump; all old envelopes are stale and ignored by `responsesOf`; the bridge writes an empty
  snapshot (`respondents: 0`, every item `n: 0`); phones drop drafts (3.3).
- **Send after close**: `respond()` refuses locally; an envelope written by a modified client after close is not
  aggregated because the bridge stops recomputing a closed activity (01). The join page's own results view also
  stops recomputing once `state === "closed"` and shows the last computed values.
- **Hide results**: bridge keeps writing snapshots (the facilitator can show them later); card and join page hide
  them (3.2, 3.3). Board members can still read `props.results` in the doc: hiding is presentation only. State
  this in the toggle's help text if 01 does not already.
- **Board viewer without the engage doc**: sees everything through `props.results`, including spread dots.
- **Foreign peer overwrites someone's response key**: courtesy model (00, 3.5); the value is still schema-checked
  and bounded, so the worst case is a wrong placement, not a broken card.

## 6. MCP exposure

Adds one member to each union 01 defines in `packages/mcp/src/tools.ts`. Input uses loose, friendly fields and is
turned into a def by `matrixDefFrom()`.

`create_activity` input member:

```ts
z.object({
  kind: z.literal('matrix'),
  title: z.string().min(1).max(MAX_ACTIVITY_TITLE),
  items: z.array(z.union([
    z.string().min(1).max(MATRIX_MAX_ITEM_TEXT),
    z.object({ text: z.string().min(1).max(MATRIX_MAX_ITEM_TEXT), color: Color.optional() }),
  ])).min(MATRIX_MIN_ITEMS).max(MATRIX_MAX_ITEMS).describe('Things people place on the grid (1-10)'),
  preset: z.enum(MATRIX_PRESETS).optional().describe('Axis preset, default prioritization (x Effort, y Impact). custom needs xAxis and yAxis'),
  xAxis: axisInput.optional().describe('{ name, low?, high? }: horizontal axis, low on the left. Overrides the preset'),
  yAxis: axisInput.optional().describe('{ name, low?, high? }: vertical axis, low at the bottom'),
  quadrants: z.object({ topLeft: q, topRight: q, bottomLeft: q, bottomRight: q }).partial().optional(),
  showSpread: z.boolean().optional().describe('Keep up to 50 individual placements per item for hover (default true)'),
  requireAll: z.boolean().optional().describe('People must place every item (default false: items can be skipped)'),
  anonymous: z.boolean().optional(), presenterCanAnswer: z.boolean().optional(),   // from 01
})
```

`preset: "custom"` without both axis names: `invalid_input`, "a custom matrix needs xAxis.name and yAxis.name".

`respond_activity` data member (validated, then converted to `MatrixResponse` by item index):

```ts
z.object({
  kind: z.literal('matrix'),
  places: z.array(z.object({
    item: z.number().int().min(0).max(MATRIX_MAX_ITEMS - 1).describe('0-based item index'),
    x: z.number().int().min(0).max(100), y: z.number().int().min(0).max(100),
  })).min(1).max(MATRIX_MAX_ITEMS),
})
```

Bad index (`item >= items.length`) or a repeated index: `invalid_input`.

`get_activity_results` output for a matrix (the kind-specific part; 01 adds `id`, `state`, `hidden`, `revision`):

```jsonc
{
  "kind": "matrix",
  "title": "Where does each item belong?",
  "axes": { "x": { "name": "Effort", "low": "Low", "high": "High" }, "y": { "name": "Impact", "low": "Low", "high": "High" } },
  "quadrants": { "topLeft": "Quick wins", "topRight": "Big bets", "bottomLeft": "Fill-ins", "bottomRight": "Time sinks" },
  "scale": "0-100, x left to right, y bottom to top",
  "respondents": 12,
  "items": [
    { "index": 0, "id": "a1B2c3", "text": "Dark mode", "answers": 12, "x": 62.3, "y": 80.1, "spreadX": 11.2, "spreadY": 6.4, "quadrant": "topRight", "quadrantLabel": "Big bets" },
    { "index": 1, "id": "d4E5f6", "text": "Offline export", "answers": 0, "x": null, "y": null, "spreadX": 0, "spreadY": 0, "quadrant": null, "quadrantLabel": null }
  ],
  "yourAnswer": [{ "item": 0, "x": 70, "y": 85 }]        // null when the agent has not answered
}
```

- Individual dots are not in this output. Optional input `includeDots: true` adds `dots: [[x, y], ...]` per item
  (max 50, no names). Names only come through 01's raw-responses field, which already follows the "not anonymous,
  capped, marked untrusted" rule.
- Item texts, axis names and quadrant labels are board/participant-adjacent text: the tool description carries
  01's `UNTRUSTED_NOTE`.

`activity` tool: no new actions. `export_stickies` on a matrix uses `matrixExportPlan` and returns
`{ frameId, created: <n>, stickies: [{ id, item: 0, x, y }] }`.

Example calls:

```jsonc
// 1. create
{ "name": "create_activity", "arguments": { "boardId": "b1", "kind": "matrix", "title": "Which ideas first?",
  "items": ["Dark mode", "Offline export", "Templates"], "preset": "prioritization" } }
// -> { "id": "shape:...", "kind": "matrix", "state": "draft" }

// 2. start
{ "name": "activity", "arguments": { "boardId": "b1", "id": "shape:...", "action": "start" } }

// 3. answer as a participant
{ "name": "respond_activity", "arguments": { "boardId": "b1", "id": "shape:...",
  "data": { "kind": "matrix", "places": [{ "item": 0, "x": 20, "y": 90 }, { "item": 2, "x": 75, "y": 60 }] } } }

// 4. read
{ "name": "get_activity_results", "arguments": { "boardId": "b1", "id": "shape:..." } }

// 5. custom axes
{ "name": "create_activity", "arguments": { "boardId": "b1", "kind": "matrix", "title": "Vendor shortlist",
  "items": ["Vendor A", "Vendor B"], "preset": "custom",
  "xAxis": { "name": "Price", "low": "Cheap", "high": "Expensive" }, "yAxis": { "name": "Fit", "low": "Poor", "high": "Great" },
  "quadrants": { "topLeft": "Pick these" } } }

// 6. export
{ "name": "activity", "arguments": { "boardId": "b1", "id": "shape:...", "action": "export_stickies" } }
```

Also update the server instructions string and the `create_activity` description with one line: "matrix: place up
to 10 items on two axes; results are average positions on 0-100."

## 7. Files and implementation order

Paths under `apps/web/src/engage/` follow 01's layout; if 01 chose other folders, keep the file names.

Add:
- `packages/schema/src/engage/matrix.ts`: constants, schemas, presets, `matrixDefFrom`, `matrixDefaults`,
  `matrixQuadrant`, `aggregate`, `exportRows`, `csvRows`, `matrixExportPlan`, `matrixSummary`, registry entry.
- `packages/schema/src/engage/matrix.test.ts`
- `apps/web/src/engage/kinds/matrix/plot.ts`: pure geometry shared by canvas and DOM: value <-> pixel mapping,
  clamp/round, fan-out of overlapping markers. No engine imports.
- `apps/web/src/engage/kinds/matrix/plot.test.ts`
- `apps/web/src/engage/kinds/matrix/MiniGrid.tsx`: the draggable grid (pointer events) and read-only variant.
- `apps/web/src/engage/kinds/matrix/MatrixRespond.tsx` (+ `.test.tsx`): screens A, B, C.
- `apps/web/src/engage/kinds/matrix/MatrixResults.tsx` (+ `.test.tsx`): join-page results.
- `apps/web/src/engage/kinds/matrix/matrix.css`: join-page styles using 01's CSS variables.
- `apps/web/src/app/ui/engage/MatrixEditor.tsx` (+ `.test.tsx`): facilitator form.
- `apps/web/src/app/engine/activity/matrixCard.ts` (+ `.test.ts`): `matrixCardLayout`, `drawMatrixCard`,
  `matrixCardHit`. Imports the engine theme; must not be imported from `src/join` or `src/engage/kinds`.
- `apps/web/src/sync/engage.matrix.test.ts`: two-doc sync test.
- `packages/mcp/test/engage.matrix.test.ts` (or a `describe('matrix')` block in 01's `engage.test.ts`).

Change (one line or one union member each):
- `packages/schema/src/engage/index.ts`: register the kind; add `MatrixDef` / `MatrixResults` to the unions.
- 01's web kind registry (editor, respond, results, card draw, hit test): add `matrix`.
- 01's "Engage" add menu: entry "2x2 matrix" with an icon in `apps/web/src/app/ui/icons.tsx` (2x2 grid with a dot;
  original drawing).
- `packages/mcp/src/tools.ts`: union members and output mapper (section 6), description line.
- 01's export code, if "Proposed change to 00" item 1 lands as the fallback branch.
- No change to `vite.config.ts` (no new origins), `room.ts`, or `collab.ts`. No new dependencies.

Order (one small commit each; `npm run typecheck && npm test` green after every commit):

1. `schema: matrix constants, def, presets, matrixDefFrom` + tests.
2. `schema: matrix response and results schemas` + tests (incl. size cap test).
3. `schema: matrix aggregate` + tests for every edge case in 4.6.
4. `schema: matrix exportRows, csvRows, export plan, summary; register kind` + tests.
5. `web: matrix plot geometry` + tests.
6. `web: MiniGrid and MatrixRespond (join page)` + jsdom tests.
7. `web: MatrixResults on the join page` + tests.
8. `web: matrix card drawing, hover spread, hit test` + render tests.
9. `web: MatrixEditor and add-menu entry` + tests.
10. `web: matrix export to a 2x2 frame` (through `exportPlan`) + test; two-doc sync test.
11. `mcp: matrix in create_activity, respond_activity, get_activity_results, export` + tests.
12. Run `npm run typecheck && npm test && npm run build`; check the join chunk graph test from 01 still passes
    (no engine import) and that no file, id or copy contains "miro" (`git grep -i miro -- apps packages` shows
    only the existing `vs/miro` marketing page).

## 8. Tests

`packages/schema/src/engage/matrix.test.ts`
- def: `matrixDefaults()` parses; each preset in `MATRIX_PRESETS` resolves to axes and quadrant labels within caps.
- def: rejects 0 items, 11 items, empty item text, 81-char item, duplicate item ids, bad item id (`__proto__`,
  `a|b`), 31-char axis name, empty axis name, unknown preset, unknown color.
- `matrixDefFrom`: strips control and bidi characters; trims and cuts to caps; drops empty items; assigns ids and
  cycling colors; fills axes from the preset; switches to `custom` when labels differ from the preset; throws on
  no items and on custom without axis names.
- response: accepts 1 to 10 places; rejects empty, 11 places, x = 100.5, x = -1, y = 101, string numbers, a 4th
  tuple member, a record instead of an array.
- results: accepts aggregate output; rejects `whoIndex >= who.length`, 51 dots, 11 items, x = 100.1.
- results: worst-case snapshot JSON is under 10 000 characters.
- aggregate: empty responses -> every item `n: 0, x: null`.
- aggregate: mean and standard deviation of known values (for example x 0, 50, 100 -> 50, 40.8).
- aggregate: rounding to 1 decimal (1, 2, 2 -> 1.7).
- aggregate: skipped items lower that item's `n` only; `respondents` counts people with at least one placement.
- aggregate: placements for a deleted item id are ignored; a response with only deleted ids is not a respondent.
- aggregate: repeated item id in one response: first wins.
- aggregate: malformed `data` is skipped without throwing.
- aggregate: same responses in shuffled order -> deep-equal result.
- aggregate: anonymous -> no `who`, 2-member dots sorted by x then y, even when envelopes carry names.
- aggregate: named -> `who` cleaned and cut to 24, empty name -> "Guest", dot who-indexes match.
- aggregate: 60 respondents -> `n` 60, 50 dots per item, `who.length` 50, sample is the first 50 keys.
- aggregate: `showSpread: false` -> no `dots`, no `who`.
- `matrixQuadrant`: 50/50 is `tr`; 49/50 `tl`; 50/49 `br`; 0/0 `bl`.
- `exportRows`: text with quadrant label and numbers; "no answers" row; empty quadrant label omitted.
- `csvRows`: header uses axis names; a cell starting with `=` is neutralized.
- `matrixExportPlan`: sticky centers match averages (0/0 bottom left, 100/100 top right, clamped inside the plot);
  two items at the same average are offset; items with `n = 0` go to the "Not placed" row and the frame grows;
  empty quadrant labels create no text; never more than `MATRIX_EXPORT_MAX_RECORDS`; null results still give a
  frame with axes.
- `matrixSummary`: text for results, for 0 answers, and for hidden.

`apps/web/src/engage/kinds/matrix/plot.test.ts`
- value -> pixel -> value round trip at 0, 50, 100; y is inverted; pointer outside the grid clamps; fan-out is
  deterministic and keeps markers inside the plot.

`apps/web/src/sync/engage.matrix.test.ts` (board doc + engage doc + 3 participant docs via `Y.applyUpdate`)
- publish: Start copies the def into `activities`; participants read a valid `MatrixDef`.
- respond: 3 participants send; the bridge snapshot on the board has `respondents: 3` and the expected means.
- re-send: one participant changes an answer; the snapshot follows; still 3 respondents.
- malformed: a participant doc writes `{ places: "x" }` and an 11-entry response; ignored.
- stale rev: reset bumps the revision; old envelopes are ignored; the snapshot is empty; a new response counts.
- def edit while open: removing an item drops it from the snapshot; adding one shows `n: 0`.
- hide: `hideResults` true -> snapshot still written; `matrixSummary` reports hidden.
- close: a response written after close does not change the board snapshot.
- two bridges: two facilitator docs compute and write; final `props.results` equal on both.
- anonymous: no participant name appears anywhere in the board doc's update (search the encoded state for the
  name string).

`apps/web/src/engage/kinds/matrix/MatrixRespond.test.tsx` (jsdom + React Testing Library)
- renders the question, "Item 1 of 3", the item text and two sliders with labels from the def.
- Next is disabled until a slider moves; moving one slider sets the other axis to 50.
- "Keep in the middle" places at 50/50.
- pointer down on the grid places the dot (mock `getBoundingClientRect`); drag past the edge clamps to 0/100.
- Skip is shown when `requireAll` is false and hidden when true; with `requireAll`, "Review" stays disabled
  until every item is placed.
- review lists placed and skipped items; "Send answers" disabled with nothing placed.
- submit calls `respond` once with `{ places: [[id, x, y], ...] }` in item order, integers only.
- sent screen shows "Change my answers"; changing and re-sending calls `respond` again with new values.
- closed activity: shows "This activity is closed." and no inputs.
- revision change: draft is cleared, banner text shown, back at item 1.
- item removed mid-way: no crash, progress recalculates.
- offline: shows the queued message (01's queue mocked).
- draft: restored from `localStorage`; a corrupt stored value is ignored.
- a11y: sliders have `aria-label` and `aria-valuetext`; focus is on the item heading after Next; grid is
  `aria-hidden`.
- item text `<img src=x onerror=1>` renders as text (no element created).

`apps/web/src/engage/kinds/matrix/MatrixResults.test.tsx`
- renders one numbered marker per item with answers; hidden -> "The host will show the results."; own placements
  listed as "You"; the hidden table has the same numbers; 0 answers -> "No answers yet".

`apps/web/src/app/engine/activity/matrixCard.test.ts` (pattern of `engine/render.test.ts`, mock 2D context)
- layout: plot is square and inside the card for default, minimum and wide sizes.
- draft: no markers drawn; legend drawn.
- results: marker centers match `plot` mapping for each item; items with `n: 0` have no marker.
- hidden: no marker and no dot drawn; "Results hidden" text drawn.
- focus: with a focused item, its dots are drawn (count = `dots.length`) and other markers use reduced alpha;
  with `showSpread` false no dots.
- `matrixCardHit`: point on a marker returns that item; on a legend row returns that item; elsewhere null.
- overlapping markers fan out (distinct centers).
- every theme in `THEMES`: draws without throwing; axis text uses the theme ink.
- invalid `results` (fails schema) draws the empty state.
- `env.animate === false`: markers at final positions (no tween).

`apps/web/src/app/ui/engage/MatrixEditor.test.tsx`
- preset select fills axes and quadrant labels; editing a label switches to Custom; add stops at 10 items;
  removing keeps other items' ids; reorder keeps ids; save calls back with a def that passes `MatrixDef`;
  validation messages for no items and empty question; "old axes" warning shows when results exist.

Export (in 01's export test file or `matrixCard.test.ts` neighbors)
- web export creates a frame next to the card with stickies parented to it, in one undo step; refuses when
  `records + MATRIX_EXPORT_MAX_RECORDS > MAX_RECORDS` with a message.

`packages/mcp/test/engage.matrix.test.ts` (in-memory client, `test/collab.test.ts` pattern)
- create with a preset: shape exists, def has resolved axes; with string items and with `{ text, color }` items.
- create custom without axis names -> `invalid_input`; 11 items -> error; 0 items -> error.
- start, respond, results: averages, `answers`, `quadrant`, `quadrantLabel`, `yourAnswer`.
- respond: bad index, repeated index, x = 101, non-integer -> `invalid_input`; respond when stopped -> error.
- a second respond from the same agent replaces the first (respondents stays 1).
- results default has no `dots`; `includeDots: true` adds them, max 50, no names.
- reset clears results; hide/show toggles `hidden` and keeps numbers.
- `export_stickies`: returns `frameId`, sticky ids; stickies are inside the frame at positions matching averages.
- tool list still ends with 01's engage tools (no new tool names).

## 9. Security, abuse, performance

Security and abuse:
- Every string from a facilitator or participant goes through `cleanText` with a named cap, and is rendered as
  text (React text nodes, `fillText`). No `innerHTML`, no links, no markdown.
- Responses are arrays of bounded integers; no participant-controlled object keys reach a `Record` (avoids
  `__proto__`-style keys). Item ids are `[A-Za-z0-9]{4,12}`.
- Response size is bounded: at most 10 tuples. An oversized or malformed value is ignored on read; it still
  sits in the engage doc (same limitation as ballots; 00, 3.5).
- A hostile peer can overwrite others' keys or stuff up to `MAX_RESPONDENTS` fake keys to drag averages. Not
  preventable in P2P; the card shows the answer count so a facilitator can spot a count above the audience size,
  and Reset clears it. Documented, not solved.
- Anonymous: no names in the snapshot, dots sorted per item (no cross-item linking). With very few respondents a
  dot can still be attributed by deduction; the "Show individual answers" help text adds: "With few people,
  answers may be easy to attribute."
- Hide results is presentation only (section 5).
- `localStorage` drafts are parsed with zod before use.
- CSV cells are neutralized against formula injection.
- Export respects `MAX_RECORDS` and adds no draw points (`MAX_TOTAL_POINTS` unaffected).

Performance (target 100 participants, cap 200):
- Participant: 1 doc write per send, about 150 bytes for 10 items. 100 people = 100 small updates.
- `aggregate`: O(respondents x items) = 2 000 steps at the cap; well under 1 ms. Runs at most 1 per second on the
  bridge and at most 2 per second on a phone.
- Board snapshot: under 10 KB worst case, written only when changed, at most 1 per second while answers arrive.
  A 100-person round is about 100 writes at most. Replaced `props` values are garbage-collected by Yjs. If
  profiling in step 10 shows board-doc growth above 1 MB for a 100-person round, switch the bridge to write
  `dots`/`who` only every 5th snapshot and on close (keep averages every second); note it in the PR.
- Canvas: at most 10 markers plus 50 dots for the focused item; layout is cached per `(shape id, w, h, results
  identity)`; the tween runs only while a marker is moving.
- Join page: SVG/DOM with at most 10 markers; no canvas, no engine code in the chunk.

## 10. Acceptance criteria

- [ ] "2x2 matrix" can be added from the Engage menu; the card shows axes, quadrant labels and a numbered legend
      in draft.
- [ ] Editor enforces 1 to 10 items and all text caps; six presets fill axis names, end labels and quadrant
      labels; edits switch the preset to Custom.
- [ ] On a 320 px wide phone a participant can place each item by dragging the dot, tapping the grid, or using
      two sliders; all three stay in sync; every control is at least 44 px.
- [ ] The whole flow works with keyboard only and with a screen reader (sliders labelled, values announced,
      focus moves per item).
- [ ] Skipping works when "Everyone must place every item" is off; sending is blocked until complete when on.
- [ ] After sending, the participant sees "Sent", can change answers while open, and sees group averages unless
      results are hidden.
- [ ] The card shows each item at the mean of all placements (1 decimal), updates within about 1 s of a
      response, and shows the answer count.
- [ ] With "Show individual answers" on, hovering (or pinning via legend / number keys) shows up to 50 individual
      dots; named activities show the person's name on a dot; anonymous ones never store names in the board doc.
- [ ] With it off, the board doc holds no individual placements.
- [ ] Hide, show, stop and reset behave as in 3.2; reset makes phones answer again from item 1.
- [ ] Presenter can answer from the card when the setting is on.
- [ ] Export creates one frame with axis lines, labels and one sticky per item at its average position, items
      without answers in a "Not placed" row, in a single undo step.
- [ ] CSV download has one row per item with answers, both averages, both spreads and the quadrant.
- [ ] MCP: `create_activity` (matrix), `respond_activity`, `get_activity_results`, `activity export_stickies`
      work as in section 6.
- [ ] The card draws correctly under every board theme; no hard-coded colors.
- [ ] The join chunk does not include the canvas engine; no new CSP origin; no new dependency.
- [ ] No "miro" in any new name, id, asset or copy.
- [ ] `npm run typecheck && npm test && npm run build` pass.

Out of scope:
- Custom background image for the grid.
- Numeric axis ranges or tick labels.
- More than 10 items; more than 2 axes; a third dimension as dot size.
- Showing other people's individual dots on phones.
- Syncing the presenter's hover focus to other board viewers or to the presentation view.
- Weighted votes, per-segment results, AI clustering.
- De-overlapping exported stickies beyond the fixed cascade offset.
- Per-item live writes while dragging (only the final send is synced).

## 11. Open questions for the product owner

1. **Names on spread dots in named activities?** The competitor shows voter avatars on hover. Recommended: yes,
   show the name in the tooltip of a hovered dot when the activity is not anonymous (as planned). Alternative: never
   show who placed what on the card, names only in CSV.
2. **One item per screen or one long list?** AhaSlides uses a scrolling list of slider pairs. Recommended: one
   item per screen with the mini grid plus a review screen (as planned): bigger touch targets, and the grid makes
   the two axes obvious. Cost: more taps for 10 items.
3. **Skipping allowed by default?** Recommended: yes (`requireAll` off). People often do not know some items, and
   forced midpoints pull averages to the center.
4. **Preset names and quadrant labels** (table in 3.1) are our own wording. Recommended: ship as listed; the
   owner may want different words for "Big bets", "Time sinks", "Fill-ins".
5. **Exported stickies: text only, or text plus numbers?** Recommended: item text only (stickies get reused in
   later work; numbers are in the CSV). Alternative: add a second line "Effort 62 · Impact 80".
