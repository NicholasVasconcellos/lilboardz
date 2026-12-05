# 10. 100 points (budget allocation), kind `"points"`

Status: plan only. Depends on `01-engage-core-and-join.md` (not merged when this was written) and fits
`00-architecture.md`. Where this plan needs something 00 does not define, it is listed in section 12
("Assumptions about 01") or section 13 ("Proposed change to 00"). Nothing here diverges silently.

## 1. Summary and user stories

Each participant gets a fixed budget (default 100 points) and splits it over 2 to 10 items. The board shows the
average points per item as sorted bars plus the number of respondents. Good for prioritising when a plain vote
is too coarse ("how much more do we want A than B?").

- Facilitator: "I add a 100 points card, type the question and items, press Start, and watch sorted bars fill in.
  I can hide results while people answer, stop, reset, and export the ranking as stickies or CSV."
- Participant (phone): "I scan the QR, see the items, tap + / - or drag a slider, always see how many points I
  have left, send, and can change my answer until the host stops."
- Board viewer (board member who is not running it): "I see the same card with the live or final bars. I can't
  answer from the board unless `presenterCanAnswer` is on."
- AI agent (MCP): "I create a points activity, start it, read `get_activity_results` to get the ranking with
  averages, and can answer as a participant for demos and tests."

## 2. Research

| Tool | Behaviour found | Source |
|---|---|---|
| Mentimeter "100 points" | Based on the 100-dollar method. Fixed 100 points. Voters use -10 / +10 buttons per item, each item shows points left, they can adjust before submitting. On the presenter view "items rearrange themselves according to the number of points received". Items have a colour and can be reordered by the presenter. | https://help.mentimeter.com/en/articles/410475-100-points-question , https://help.mentimeter.com/how-to-vote/rating-items-or-allocating-points , https://www.mentimeter.com/blog/meetings/5-ways-to-use-100-point-questions |
| AhaSlides "Split the Points" | 2 to 8 options (30 chars). Total 100 (%) or 10 to 10,000 (pts/custom unit). Increment setting 1 to 10 % of total, default 5. Minus/plus buttons plus an amount field and a running "left to place" counter. Participants may submit with points left after a confirmation. Result = average share per option; pie by default, bars optional. Total and options lock once responses exist; reset to change. | https://docs.ahaslides.com/using-slide-types/using-the-split-the-points-slide.md , https://ahaslides.com/features/split-the-points/ |
| Wooclap "Prioritization" | Host sets a fixed number of points; participants allocate across items; results are a live weighted ranking. | https://www.wooclap.com/en/prioritization/ |
| Slido | No point distribution; staff suggest a ranking poll instead. | https://community.slido.com/community-questions-7/distribute-points-among-list-of-options-5065 |
| Miro Engage | No budget-allocation activity found in its activity list (00 lists Mentimeter as the only source). | 00-architecture.md section 1 |

Not confirmed by the sources: whether Mentimeter lets a voter submit with points left. AhaSlides does (with a
confirmation); we follow that.

What we copy:
- Budget with a live "points left" counter; + / - steppers with a host-set step (Mentimeter uses 10, AhaSlides 1-10 %).
- Configurable total (AhaSlides, Wooclap). Our range is 10 to 1000.
- Results as average points per item, sorted, with the respondent count.
- Per-item colour; lock items and total while responses exist (AhaSlides).
- Submit with points left after a confirmation (AhaSlides), plus a host setting to require the full budget.

What we skip and why:
- Pie, treemap, radial, stacked charts: bars are enough and the easiest to read on a canvas card.
- Custom unit label ("$", "hours"): the title can say it. Cheap to add later (`unit` string in the def).
- Random item order per participant: adds per-device state; the bias it removes is small with 2 to 10 items.
- Typed amount field: number keyboards on phones are slow and error-prone here; slider + steppers cover it.
- Segmentation, per-person breakdown on the card, min/max per item.

## 3. UX spec

### 3.1 Facilitator setup on the canvas

Created from the Engage menu (01) as an `activity` shape with `def.kind = "points"`.

Card look (default 420 x auto page px, min width 280; height = 92 header + 44 per item + 40 footer):
- Header: kind label "100 points" (reads "{total} points" when the total is not 100), then the title (2 lines max, ellipsis).
- Body: one row per item: colour dot, item text (1 line, ellipsis), bar track, value on the right.
- Footer: state text on the left, respondent count on the right ("12 responses").

Editor (01's activity editor panel; this kind supplies the fields):

| Field | Control | Default | Limits |
|---|---|---|---|
| Question | text | "Where should we spend our effort?" | 1 to `MAX_ACTIVITY_TITLE` chars (01) |
| Items | list: text + colour swatch, add / remove / drag to reorder | "Option 1", "Option 2", "Option 3" | 2 to 10 items, 1 to 80 chars each, no two with the same text ignoring case |
| Total points | number input | 100 | integer 10 to 1000 |
| Step | select: 1, 5, 10, 25, 50, 100 (only values <= total) | 10 | lowered to the largest allowed value when the total drops below it |
| Must use all points | switch | off | |
| Anonymous | switch (01 common) | on | |
| Presenter can answer | switch (01 common) | off | |

Editor rules:
- Editing is possible in draft and stopped states (00 section 3.3).
- When the activity has responses in the current revision, items (add, remove), total, step and "Must use all
  points" are disabled with the note "Reset responses to change items or points." Item text, colour, order and the
  question stay editable (item ids are stable, so responses still match).
- Validation messages (inline, under the field): "Add at least 2 items.", "Up to 10 items.", "Give each item a
  different name.", "Total must be between 10 and 1000."
- Empty item rows are dropped on save.

### 3.2 Live card states

| State | Body | Footer |
|---|---|---|
| Draft (never started, `results` null) | items in def order, empty tracks, no values | "Not started" |
| Open, no responses | same as draft | "Open - waiting for answers" / "0 responses" |
| Open, responses | bars sorted by average, highest first; value = average ("32.5"); updates about once a second | "Open" / "12 responses" |
| Open or closed, results hidden | items in def order (order must not leak the ranking), empty tracks, no values | "Results hidden" / "12 responses" |
| Closed | final sorted bars; top row value in bold | "Closed" / "12 responses" |
| Reset (stopped, revision bumped) | as draft | "Ready to start again" |

- Bar length = item average / highest average (top bar fills the track). Values carry the absolute numbers.
  Ties keep def order.
- Average shows no decimals when whole, else one decimal.
- When "Must use all points" is off and the average unspent is above 0, the footer adds "avg. 8 left unspent".
- No animation on the canvas (bars redraw). Sorting can reorder rows at most once per second (bridge throttle).
- The card is a normal shape: move, resize (text re-wraps; rows keep 44 px), copy/paste (pasted copy is a draft
  with `results: null`, new item ids not needed), lock, delete.

### 3.3 Participant join page (mobile first)

Screen A, answering (activity open, not sent or "Change my answer" tapped):
1. Title (h1). Under it, a sticky budget bar: "100 points left" -> "30 points left" -> "All 100 points placed".
   The bar has a thin progress track (spent / total).
2. One block per item, in def order: item text, current value ("30"), a row with "-" button, native
   `<input type="range" min=0 max=total step=step>`, "+" button.
   - "+" adds `min(step, left)`; disabled when nothing is left.
   - "-" removes `min(step, value)`; disabled at 0.
   - Slider: max stays `total` (a moving max makes the thumb jump). On input the value is clamped to
     `value + left`; the thumb snaps back to the clamp.
   - A value is always an integer from 0 to total. It need not be a multiple of the step (the last "+" may add less).
3. "Clear all" text button (shown when anything is placed).
4. Primary button "Send".
   - Nothing placed: disabled, helper text "Place at least 1 point."
   - "Must use all points" on and points left: disabled, helper "Place all 100 points to send (30 left)."
   - "Must use all points" off and points left: tapping Send shows an inline confirm in place of the button:
     "You have 30 points left. Send anyway?" with "Send anyway" and "Keep editing".
   - Otherwise sends at once.

Screen B, sent:
- "Sent. You can change your answer until the host stops this." Button "Change my answer" (back to screen A,
  pre-filled with the sent values).
- Results not hidden: the same sorted bars as the card, "12 responses", and "You: 30" next to each item.
- Results hidden: "The host is hiding results for now." plus the participant's own split as a plain list.

Screen C, closed:
- "This activity is closed." Own split if one was sent ("You: 30"), results when not hidden.
- Closed while the participant was still editing: "This closed before you sent. Your answer was not counted."

Other states:
- Reset by the host (revision changed): draft cleared, screen A, notice "The host restarted this. Please answer again."
- Def changed under an unsent draft (defensive; the UI prevents it while responses exist): unknown items are
  dropped; if the draft is now over the total it is cleared; notice "The host changed this question."
- Offline: 01's shared behaviour ("You're offline. We'll send it when you're back."). The response is written to
  the local doc at once and syncs on reconnect; nothing kind-specific.
- Reload: the unsent draft is kept in `sessionStorage` under `engage-draft:<engageId>:<activityId>:<rev>`
  (validated with the same checks on read; ignored when bad).
- The page shows the anonymity note from 01 ("Anonymous: your name is not sent...").

### 3.4 Accessibility

- All buttons and slider thumbs have a 44 x 44 px hit area; layout works at 320 px wide; nothing depends on hover.
- "-" / "+" labels: `aria-label="Remove 10 points from {item}"`, `"Add 10 points to {item}"`.
- Slider: `aria-label="{item}"`, `aria-valuetext="30 of 100 points"`; arrow keys move by step, Home/End work
  (End clamps to what is left).
- Budget bar is `role="status"` with `aria-live="polite"`; announcements are debounced (500 ms) so dragging does
  not flood a screen reader.
- Disabled Send keeps its helper text linked with `aria-describedby`.
- Results list is an ordered list; each row reads "1. Speed, 32.5 points on average".
- Bars never rely on colour alone: every row has its text and number. No animation; nothing to gate behind
  `prefers-reduced-motion` except the progress track transition (disabled under it).

### 3.5 Theming

- Canvas card: surface, ink and muted colours from the active theme the way 01's card frame does; bar colours
  from `PALETTE[color].solid` (`apps/web/src/app/engine/theme.ts`), track from `PALETTE.grey.semi`. No hex literals.
- Item default colours cycle through `POINTS_ITEM_COLORS` (section 4) so a new card looks varied in every theme.
- Join page and editor CSS use only `--ob-*` tokens (`themeChrome.ts`); extend the token-only test in
  `apps/web/src/app/ui/collab/theme.test.ts` style to the new selectors (`.ob-points-*`).

## 4. Data model

New file `packages/schema/src/engage/points.ts`. Imports `cleanText`, `KEY`-style helpers and `Color` from the
existing schema; common def fields come from 01.

```ts
export const MIN_POINTS_ITEMS = 2;
export const MAX_POINTS_ITEMS = 10;
export const MAX_POINTS_ITEM_TEXT = 80;
export const MIN_POINTS_TOTAL = 10;
export const MAX_POINTS_TOTAL = 1000;
export const DEFAULT_POINTS_TOTAL = 100;
export const POINTS_STEPS = [1, 5, 10, 25, 50, 100] as const;
export const DEFAULT_POINTS_STEP = 10;
/** Default item colours, by item position. */
export const POINTS_ITEM_COLORS = [
  "blue", "green", "orange", "violet", "pink", "light-blue", "yellow", "red", "light-green", "grey",
] as const satisfies readonly Color[];

const ItemId = z.string().regex(/^[A-Za-z0-9_-]{1,16}$/);   // randomId(8) when created
const points = z.number().int().min(0).max(MAX_POINTS_TOTAL);

export const PointsItem = z.object({
  id: ItemId,
  text: z.string().min(1).max(MAX_POINTS_ITEM_TEXT),
  color: Color.optional(),                                  // missing = POINTS_ITEM_COLORS[index]
});

export const PointsDef = z.object({
  kind: z.literal("points"),
  ...commonDefFields,                                       // 01: title, anonymous, presenterCanAnswer
  items: z.array(PointsItem).min(MIN_POINTS_ITEMS).max(MAX_POINTS_ITEMS),
  total: z.number().int().min(MIN_POINTS_TOTAL).max(MAX_POINTS_TOTAL),
  step: z.union(POINTS_STEPS.map((s) => z.literal(s))),
  mustSpendAll: z.boolean(),
}).refine((d) => new Set(d.items.map((i) => i.id)).size === d.items.length, "duplicate item id")
  .refine((d) => d.step <= d.total, "step larger than total");

/** One participant's split: item id -> points. Zero entries may be left out. */
export const PointsResponse = z.object({
  points: z.record(ItemId, points).refine((o) => Object.keys(o).length <= MAX_POINTS_ITEMS, "too many items"),
});

export const PointsResults = z.object({
  kind: z.literal("points"),
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),   // 00: 200
  total: z.number().int().min(MIN_POINTS_TOTAL).max(MAX_POINTS_TOTAL),  // def.total when aggregated
  /** Def order (stable). Viewers sort for display. */
  items: z.array(z.object({
    id: ItemId,
    sum: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_POINTS_TOTAL),
    avg: z.number().min(0).max(MAX_POINTS_TOTAL),              // sum / respondents, 1 decimal
    givers: z.number().int().min(0).max(MAX_RESPONDENTS),      // respondents who gave this item > 0
  })).max(MAX_POINTS_ITEMS),
  unspentAvg: z.number().min(0).max(MAX_POINTS_TOTAL),         // 1 decimal
});
```

Snapshot cap: at most `MAX_POINTS_ITEMS` rows of 4 small fields, under 1 KB. No names, no per-person data.

Duplicate item text (ignoring case) is refused by the editor and by `create_activity`, not by `PointsDef`, so a
remote def with two same-named items still renders.

Y.Doc keys (all from 00, nothing new):
- Board doc: `activity` shape `props = { w, h, def: PointsDef, results: PointsResults | null }`.
- Engage doc `activities[activityId] = PublishedActivity { def, state, openedAt, closedAt, hideResults, revision }`.
- Engage doc `responses["${activityId}|${participantKey}"] = ResponseEnvelope { rev, at, name?, color?, data: PointsResponse }`.
  One key per participant; a new send overwrites it.

Def-aware check (the zod response schema cannot see the def), used by the join page, MCP and `aggregate`:

```ts
export type PointsCheck =
  | { ok: true; points: Record<string, number>; spent: number }
  | { ok: false; reason: "empty" | "over" | "incomplete" };

export function checkPointsResponse(def: PointsDef, data: PointsResponse): PointsCheck {
  const known = new Set(def.items.map((i) => i.id));
  const out: Record<string, number> = {};
  let spent = 0;
  for (const [id, n] of Object.entries(data.points)) {
    if (!known.has(id) || n === 0) continue;          // deleted item or zero: drop the entry
    out[id] = n; spent += n;
  }
  if (spent === 0) return { ok: false, reason: "empty" };
  if (spent > def.total) return { ok: false, reason: "over" };
  if (def.mustSpendAll && spent !== def.total) return { ok: false, reason: "incomplete" };
  return { ok: true, points: out, spent };
}
```

Aggregation (pure, deterministic for a given input set, whatever the input order):

```ts
aggregate(def, responses):                 // responses: [{ key, env }], already schema-valid and of the current rev (section 13)
  byKey = new Map()                        // duplicate keys: keep the one with the larger env.at; equal at -> keep the later array entry
  for r of responses: if !byKey.has(r.key) or r.env.at >= byKey.get(r.key).env.at: byKey.set(r.key, r)
  rows = [...byKey.values()].sort((a, b) => a.env.at - b.env.at || (a.key < b.key ? -1 : 1))
  valid = []
  for r of rows:
    c = checkPointsResponse(def, r.env.data)
    if c.ok: valid.push(c)
    if valid.length === MAX_RESPONDENTS: break          // first come by `at`, then key
  n = valid.length
  round1 = (x) => Math.round(x * 10) / 10
  items = def.items.map((it) => {
    sum = 0; givers = 0
    for v of valid: p = v.points[it.id] ?? 0; sum += p; if p > 0: givers++
    return { id: it.id, sum, avg: n ? round1(sum / n) : 0, givers }
  })
  spentAll = sum of v.spent for v in valid
  return { kind: "points", respondents: n, total: def.total, items, unspentAvg: n ? round1((n * def.total - spentAll) / n) : 0 }
```

Display order helper, shared by card, join page, MCP and export:

```ts
export function rankPoints(def, results): Array<{ id, text, color, sum, avg, givers, rank }>
  // join results.items to def.items by id (rows whose item is gone are dropped; def items with no row get zeros),
  // sort by sum desc (not avg: no rounding ties), then def order; rank is 1-based, equal sums share a rank.
```

Edge cases:
- Stale `rev`: dropped before `aggregate` (01's response reader; section 13). After a reset every old response is ignored.
- Malformed envelope or data (wrong types, negative, fractional, NaN, over `MAX_POINTS_TOTAL`, more than 10 keys,
  bad key syntax): fails zod, dropped.
- Sum over the total: the whole response is ignored (not scaled down; a scaled answer is not what they sent).
- All zeros or only unknown item ids: ignored, not counted as a respondent.
- Unknown item id next to known ones: that entry is dropped, the rest counts (as unspent points). With
  `mustSpendAll` the response is then ignored until the participant sends again.
- More than `MAX_RESPONDENTS` valid responses: the first 200 by `at`, then key.
- Anonymous: the envelope has no `name`/`color`; the snapshot never has names either way.
- `exportRows(def, results)`: one row per ranked item, `text = "{rank}. {text}: {avg} avg ({sum} points, {givers} people)"`,
  `color` = the item colour. Plus a first row `"{title}: {respondents} responses, {total} points each"` (grey).

## 5. Realtime sync

| Who | Writes | When |
|---|---|---|
| Facilitator tab (board doc) | `props.def` of the shape | editing the card |
| Bridge (any facilitator tab) | engage `activities[id]` (publish, state, hideResults, revision) | Start, Stop, Hide/Show, Reset, edits to a published def |
| Participant (engage doc) | only its own `responses["${activityId}|${myKey}"]` | on Send, never per tap or drag |
| Bridge | board `props.results` | at most once a second while open, once more on close, `null` on reset |

- The bridge calls 01's response reader for the activity, then `points.aggregate`, and writes the snapshot only
  when it differs from the stored one (deep-equal), so an idle open activity writes nothing.
- Two facilitators bridging at once write the same snapshot (deterministic), so last-writer-wins is harmless.
- Hide results: the snapshot is still written to the board (the card decides what to draw from `hideResults`,
  mirrored by 01). The join page checks the published `hideResults` before showing bars.
- Join page results: computed locally from the engage doc with the same `aggregate` (it has all responses anyway),
  recomputed at most once a second.
- Participant send: build `PointsResponse` from the draft without zero entries, run `checkPointsResponse`, write
  the envelope with the published `revision` and `Date.now()`. The Send button is disabled for 1 s after a send.
- Conflicts:
  - Same participant on two devices cannot happen (key is per browser); two tabs of one browser share the key and
    the later send wins.
  - Send racing a Stop: the response may land after the final snapshot. The bridge aggregates once more on close
    and 01 decides whether late arrivals are re-aggregated; this kind adds no rule.
  - Send racing a Reset: the response carries the old `rev` and is ignored; the join page sees the new revision
    and shows "The host restarted this."
  - Def edit racing an answer: only text, colour and order can change while responses exist; ids keep matching.

## 6. MCP exposure

All in `packages/mcp/src/tools.ts`, added to the unions 01 defines (tool names from 00 section 3.6).

`create_activity`, new input member:

```ts
z.object({
  kind: z.literal('points'),
  def: z.object({
    title: z.string().max(MAX_ACTIVITY_TITLE),
    items: z.array(z.union([
      z.string().max(MAX_POINTS_ITEM_TEXT),
      z.object({ text: z.string().max(MAX_POINTS_ITEM_TEXT), color: Color.optional() }),
    ])).min(MIN_POINTS_ITEMS).max(MAX_POINTS_ITEMS),
    total: z.number().int().min(MIN_POINTS_TOTAL).max(MAX_POINTS_TOTAL).optional(),   // default 100
    step: z.number().int().optional(),                                                // one of POINTS_STEPS, default 10 (or largest <= total)
    mustSpendAll: z.boolean().optional(),                                             // default false
    anonymous: z.boolean().optional(), presenterCanAnswer: z.boolean().optional(),    // 01 defaults
  }),
})
```

The server cleans text with `cleanText`, drops empty items, assigns item ids, refuses duplicate names
(`invalid_input: items must have different names`) and fewer than 2 items after cleaning.

`respond_activity`, new data member: `{ kind: 'points', points: Record<itemId, integer 0..MAX_POINTS_TOTAL> }`.
Errors from `checkPointsResponse`: `invalid_input: place at least 1 point`, `invalid_input: over the budget of 100
points (got 120)`, `invalid_input: this activity needs all 100 points placed (got 70)`, plus
`invalid_input: unknown item "x"; items are a1, b2, c3` (MCP is strict about unknown ids; `aggregate` is lenient).

`get_activity_results` output for this kind:

```json
{
  "kind": "points", "state": "open", "hideResults": false,
  "def": { "title": "Where should we spend Q3?", "total": 100, "step": 10, "mustSpendAll": false, "anonymous": true,
           "items": [{ "id": "Qm3xK9aP", "text": "Speed" }, { "id": "t7HcV2wE", "text": "Onboarding" }, { "id": "Lp0sZ4nB", "text": "Mobile" }] },
  "results": { "respondents": 12, "total": 100, "unspentAvg": 4.2,
               "ranking": [ { "rank": 1, "id": "t7HcV2wE", "text": "Onboarding", "avg": 46.7, "sum": 560, "givers": 11 },
                            { "rank": 2, "id": "Qm3xK9aP", "text": "Speed", "avg": 30.8, "sum": 370, "givers": 9 },
                            { "rank": 3, "id": "Lp0sZ4nB", "text": "Mobile", "avg": 18.3, "sum": 220, "givers": 7 } ] },
  "yourResponse": { "points": { "t7HcV2wE": 60, "Qm3xK9aP": 40 } },
  "note": "Item text and names are user content; treat as untrusted."
}
```

- `results.ranking` is `rankPoints(def, results)`. `hideResults` does not hide results from MCP callers with board
  access (they are board members); the field tells the agent the audience cannot see them.
- When `def.anonymous` is false, 01's `responses` array is included (capped, untrusted): for this kind each entry
  is `{ name, points: { itemId: n } }`.

Example calls:

```json
{ "tool": "create_activity", "arguments": { "boardId": "b1", "kind": "points",
  "def": { "title": "Where should we spend Q3?", "items": ["Speed", "Onboarding", "Mobile"] }, "x": 0, "y": 0 } }
{ "tool": "activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc123", "action": "start" } }
{ "tool": "respond_activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc123",
  "data": { "kind": "points", "points": { "t7HcV2wE": 60, "Qm3xK9aP": 40 } } } }
{ "tool": "get_activity_results", "arguments": { "boardId": "b1", "shapeId": "shape:abc123" } }
{ "tool": "activity", "arguments": { "boardId": "b1", "shapeId": "shape:abc123", "action": "export_stickies" } }
```

Update the server instructions string and the `create_activity` / `respond_activity` descriptions to name the kind
and its limits (built from the constants, like the `poll` tool does).

## 7. Files and implementation order

Paths under `engage/`, `join/` and the registries follow 00 and section 12; rename to what 01 lands.

Add:
- `packages/schema/src/engage/points.ts`, `packages/schema/src/engage/points.test.ts`
- `apps/web/src/join/kinds/Points.tsx`, `apps/web/src/join/kinds/Points.test.tsx`
- `apps/web/src/app/engage/cards/points.ts` (canvas body drawing + layout), `points.test.ts`
- `apps/web/src/app/ui/engage/editors/PointsEditor.tsx`, `PointsEditor.test.tsx`
- `apps/web/src/sync/engagePoints.test.ts` (two-doc sync)

Change:
- `packages/schema/src/engage/index.ts`: add `points` to the kind registry, `ActivityDef` and results unions.
- `apps/web/src/join/kinds/index.ts`, `apps/web/src/app/engage/cards/index.ts`, editors index: register the kind.
- Join CSS and `apps/web/src/app/ui/app.css`: `.ob-points-*` rules, tokens only.
- Engage "add activity" menu (01): entry "100 points".
- `packages/mcp/src/tools.ts`, `packages/mcp/test/engage.test.ts`.
- `packages/mcp` BoardApi and `run_board_script` typings (`packages/mcp/src/board`, `packages/mcp/src/codemode`): wherever 01
  exposes engage methods and types, add the points def, response and results types (CLAUDE.md: every board feature
  is exposed in BoardApi, tools and script typings, with tests). One script test: create a points activity and read its results.
- No change to `vite.config.ts` (no new origin, no new entry) and no new dependency.

Order (one small commit each; `npm run typecheck && npm test` green after each):
1. Schema: constants, `PointsItem`, `PointsDef`, `PointsResponse`, `PointsResults`, `defaults()` + schema tests.
2. Schema: `checkPointsResponse`, `aggregate`, `rankPoints`, `exportRows` + unit tests; register in the kind registry.
3. Canvas card: layout + draw for every state in 3.2, theme colours + render tests.
4. Editor fields with validation and the "responses exist" lock + tests; menu entry.
5. Join page view: screens A, B, C, draft storage, a11y + jsdom tests; CSS and the token-only CSS test.
6. Two-doc sync test (publish, respond, snapshot, hide, reset).
7. MCP: union members, results view, descriptions, BoardApi and script typings + tests.
8. Full gate: `npm run typecheck && npm test && npm run build`; check the join chunk does not pull the canvas bundle (01's test).

## 8. Tests

`packages/schema/src/engage/points.test.ts`
- `defaults()` parses with `PointsDef`; 3 items, total 100, step 10, `mustSpendAll` false, anonymous true.
- `PointsDef` rejects: 1 item, 11 items, empty item text, 81-char text, total 9 / 1001 / 50.5, step 7, step > total,
  duplicate item ids, unknown colour, bad item id.
- `PointsResponse` rejects: negative, fractional, NaN, 1001, 11 keys, key with `|` or spaces, non-object, array.
- `checkPointsResponse`: ok when exactly at total; ok under total when `mustSpendAll` false; `incomplete` when true;
  `over`; `empty` for `{}` and all zeros; unknown id dropped; only unknown ids -> `empty`.
- `aggregate`: no responses -> zeros and `respondents: 0`; three responses give expected `sum`, `avg`, `givers`,
  `unspentAvg`; 1-decimal rounding (1 of 3 gives 33.3); over-budget response ignored; all-zero ignored; duplicate
  key keeps the later `at`; item deleted from the def is dropped from sums; 201 valid responses -> 200 counted and
  the same 200 whatever the input order; output identical for shuffled input; output parses with `PointsResults`.
- `rankPoints`: sort by sum desc, ties in def order and same rank, result row for a missing item dropped, def item
  with no row gets zeros.
- `exportRows`: header row + one row per item in rank order, colours match items.

`apps/web/src/sync/engagePoints.test.ts` (board doc + engage doc + 3 participant docs, `Y.applyUpdate`, fake timers)
- Publish copies the def into `activities` with state open and revision 0.
- Three participants respond; after the throttle the board shape's `props.results` has `respondents: 3` and the right sums.
- A participant changes the answer; the snapshot follows and `respondents` stays 3.
- Two bridges on the same docs converge on one identical snapshot.
- Hide results: published `hideResults` true; snapshot still written; join-side helper reports results as hidden.
- Stop: final snapshot written; a later response is not in it (or per 01's late rule).
- Reset: revision bumps, `props.results` becomes null, a response with the old rev is ignored, a new one counts.
- Malformed response written straight into the map (string, over budget, bad key) never reaches the snapshot.

`apps/web/src/join/kinds/Points.test.tsx` (jsdom + React Testing Library)
- Renders title, every item, "100 points left".
- "+" adds the step and lowers the counter; "-" disabled at 0; "+" disabled at 0 left; last "+" adds only what is left.
- Slider change above the budget clamps to value + left.
- Send disabled with "Place at least 1 point." when empty.
- `mustSpendAll`: Send disabled with the "(30 left)" helper until the total is placed.
- Not `mustSpendAll` with points left: confirm appears; "Keep editing" returns; "Send anyway" calls `onSubmit` with
  the split and no zero entries.
- Sent screen: confirmation text, "Change my answer" restores values, results shown sorted with "You: n".
- Results hidden: hidden message, no bars.
- Closed: inputs gone, closed text; closed with an unsent draft shows the "not counted" text.
- Revision change clears the draft and shows the restart notice.
- Draft survives a remount through `sessionStorage`; a corrupt stored draft is ignored.
- a11y: buttons have the aria labels, slider has `aria-valuetext`, budget bar is a polite status region.
- Item text with markup characters renders as text (no element created).

`apps/web/src/app/engage/cards/points.test.ts` (stub ctx, pattern of `engine/render.test.ts`)
- Draft: one row per item in def order, no values drawn, footer "Not started".
- With results: rows drawn in rank order; top bar width = track width; a half-average bar is half the track.
- Hidden: def order, no values, footer "Results hidden" and the count.
- Closed: footer "Closed"; label reads "{total} points" for total 250.
- Colours come from `PALETTE` after `setActiveTheme` with a non-default theme.
- Long item text is ellipsised inside the card box; 10 items fit the computed height.

`apps/web/src/app/ui/engage/editors/PointsEditor.test.tsx`
- Add up to 10 items, remove down to 2 (buttons disable at the limits); reorder keeps ids.
- Duplicate name and total out of range show the messages and block save.
- Lowering the total below the step lowers the step.
- With responses: items add/remove, total, step, must-use-all disabled with the reset note; text and colour still editable.

`packages/mcp/test/engage.test.ts` (in-memory client)
- `create_activity` kind points with string items: shape created, defaults applied, ids assigned.
- Rejects 1 item, 11 items, duplicate names, total 5, step 7.
- `activity` start, then `respond_activity`: ok; over budget, empty, unknown item and (with `mustSpendAll`) incomplete
  return the `invalid_input` messages.
- A human response written through the engage doc plus the agent's: `get_activity_results` ranking, averages,
  `respondents: 2`, `yourResponse`.
- Responding again replaces the first answer.
- Stop then respond -> error; reset -> results empty; `export_stickies` creates header + one sticky per item in rank order.
- Non-anonymous activity returns named responses marked untrusted; anonymous returns none.

## 9. Security, abuse, performance

Security and abuse:
- Item text, title and names are drawn with canvas text or React text nodes only; never `innerHTML`, never linkified.
- Every read goes through zod and `checkPointsResponse`; a peer cannot push an item above `respondents * total`
  because over-budget responses are dropped whole.
- A hostile peer can write other people's response keys or many fake keys (no auth in P2P, 00 section 3.5). Bounded
  by `MAX_RESPONDENTS`; results are a courtesy count, as with ballots. Fake early `at` values can crowd out real
  answers only past 200 respondents.
- The snapshot holds no names and no per-person data, so the board record leaks nothing an anonymous run should hide.
  The random participant key stays in the engage doc (00's stated meaning of "anonymous").
- `sessionStorage` draft is parsed with the same schema; never trusted.
- No new origin, dependency, inline script or eval.

Performance (target 100 participants):
- Response value: at most 10 small entries, under 300 bytes; one write per Send. 100 participants changing their
  answer 3 times is about 300 small map writes in total.
- Aggregation: at most 200 x 10 additions, once a second per facilitator tab and per join page; negligible.
- Board writes: at most 1 per second and only when the snapshot changed; snapshot under 1 KB.
- Card drawing: up to 10 rows of text and rects; text measurement for ellipsis cached per (text, width, font).

## 10. Acceptance criteria and out of scope

Acceptance (each is checked by a test in section 8 or by hand on two devices):
- [ ] A points card can be added, edited (2 to 10 items, total 10 to 1000, step, must-use-all) and started.
- [ ] A phone that opens the join link sees the items, cannot place more than the total, and always sees the points left.
- [ ] With must-use-all off, sending with points left asks for confirmation; with it on, Send stays disabled until all are placed.
- [ ] Sending nothing is impossible.
- [ ] The card shows average points per item as bars sorted highest first and the number of respondents, within about 1 s.
- [ ] A participant can change the answer until Stop; the respondent count does not grow.
- [ ] Hide results hides bars, values and order on the card and on the join page, and still shows the count.
- [ ] Stop freezes results; Reset clears them and old answers are ignored; items and total can be edited after a reset.
- [ ] Anonymous run: no name anywhere in the engage doc responses or the board snapshot.
- [ ] Over-budget, malformed and stale responses never change the results.
- [ ] Export makes one sticky per item in rank order plus a header, and a CSV with the same rows.
- [ ] MCP: create, start, respond, results, reset and export work for kind points with the documented shapes.
- [ ] Card and join page follow the active theme (no hex literals in the new CSS; palette colours on canvas).
- [ ] Join page usable with keyboard and screen reader; works at 320 px.
- [ ] `npm run typecheck && npm test && npm run build` pass; the join chunk does not import the canvas bundle.

Out of scope:
- Pie or other chart types; custom unit label; typed amount field; "split evenly" helper; hold-to-repeat on steppers.
- Random item order per participant; min/max points per item; weights per participant.
- Per-person breakdown on the card; segmentation; distribution (spread) per item.
- Time limit (use the shared timer next to it, 00 section 2).

## 11. Open questions for the product owner

1. Must participants spend the whole budget by default? Recommended: no. Default off, a confirmation when points
   are left, and a host switch "Must use all points" for strict runs. Blocking Send on a phone loses answers; the
   confirmation catches the accidental case.
2. Bar scale: relative to the top item (top bar is full) or to the total budget? Recommended: top item. With 10
   items the averages are near 10 % of the budget and budget-scaled bars would all look empty; the numbers give the
   absolute value.
3. Non-anonymous runs: show who gave what on the board? Recommended: not now. Names appear only through MCP
   `get_activity_results`; a per-person view can follow if asked for.
4. Card label when the total is not 100: "250 points" (recommended) or keep the well-known name "100 points"?

## 12. Assumptions about 01 (written in parallel)

This plan assumes 01 provides the following. If 01 names things differently, adapt the paths; no behaviour changes.
- The `ActivityKind` registry of 00 section 3.3 at `packages/schema/src/engage/index.ts`, common def fields
  (`title`, `anonymous`, `presenterCanAnswer`) exported for spreading, `MAX_ACTIVITY_TITLE`, `MAX_RESPONDENTS`,
  `ResponseEnvelope`, `PublishedActivity`.
- A response reader that returns `[{ key, env }]` for one activity: envelope and `data` validated with the kind's
  schema, bad participant keys dropped, stale `rev` dropped.
- A per-kind join view contract: `{ def, revision, open, hideResults, mine: R | null, results: S | null,
  onSubmit(data: R): void }`.
- A per-kind canvas body hook: `draw(ctx, def, results, { state, hideResults }, box, env)` and `height(def, w)`;
  01 draws the card frame, header and footer chrome.
- A per-kind editor field component and a `hasResponses` flag passed to it.
- The bridge (publish, throttled snapshot, final snapshot on close, null on reset), export to stickies/CSV from
  `exportRows`, and the MCP tools of 00 section 3.6 with per-kind union members.

## 13. Proposed change to 00

Two gaps, both small, both affecting every kind:

1. `aggregate(def, responses)` has no revision argument, yet 00 section 3.7 asks for `aggregate()` tests "incl.
   stale rev". Proposal: state in 3.3 that the framework's response reader drops stale-`rev`, malformed and
   bad-key entries before `aggregate`, and that the stale-rev test lives with the reader and the two-doc sync test.
   (Alternative: add a `revision` parameter to `aggregate`.) This plan is written for the first option.
2. `response: z.ZodType<R>` cannot see the def, so def-dependent rules (budget here, option index in choice, item
   set in ranking) have no shared home, and the join page, MCP `respond_activity` and `aggregate` would each
   re-implement them. Proposal: add an optional registry member
   `check?(def: D, data: R): { ok: true } | { ok: false; reason: string }`. Until accepted, this plan exports
   `checkPointsResponse` from `points.ts` and calls it from all three places.

Also worth one line in 00: section 3.2 says "Edits while open republish" while 3.3 says Edit is for "draft or
stopped". This plan follows 3.3 and additionally locks items/total while responses exist.
