# R3 plan 01b: change shortcuts (Settings > Advanced)

Addendum to [01](01-shortcuts-reference.md), which listed rebinding as "out, later". Owner ask: "Add a Settings > Advanced where you can customize the shortcuts". Code refs checked against the tree on 2026-12-05.

## 1. Goal

Let a person give any working shortcut a key of their own, see a clash before it happens, and go back to the defaults for one action or all of them. Saved on the device only.

### Key decisions for Nick

- There is no Settings screen today, so the main menu's "Preferences" is renamed "Settings" and gets an "Advanced" submenu with "Customize shortcuts…". It opens the shortcuts side panel in an edit mode; the panel also gets its own "Customize" button.
- To change a key: click the action's key, press the new combo. Esc cancels. Each action holds one custom combo in this version (it replaces all of that action's default keys).
- If the combo is taken, the panel says which action has it and offers "Replace" (the other action loses just that key) or "Cancel". Nothing is ever swapped without asking.
- Some keys are refused with a reason: Esc, Tab, plain Enter and Space, and combos the browser owns (close tab, new tab, new window, reload, copy/cut/paste). Shortcuts that work while typing (Save, Bold...) must keep Ctrl/Cmd. The three "Esc to get out" actions and mouse/touch gestures can't be changed.
- Custom keys stay in this browser on this device. They don't follow you to another device, don't affect other people on the board, and the public shortcuts page and the AI tool keep showing the defaults.

## 2. Scope

In:
- Rebind one chord per action, for every entry that is dispatched, listed, has `keys`, and isn't locked (§3.3).
- Refusal rules, conflict detection against the merged map, "Replace" / "Cancel".
- Reset one, reset all. Unbound state ("Not set") after a Replace took an action's last key.
- Per-device storage with validation on load; cross-tab update.
- Fix the three review gaps in `setKeyOverrides` (mod rule, non-overridable ids, conflicts surfaced).
- Every key label in the app (menus, tooltips, `aria-keyshortcuts`, panel) follows the custom key live.

Out:
- More than one custom chord per action; key sequences ("g then a"); rebinding pointer modifiers or gestures.
- Rebinding the arrow-key nudges (`listed: false` rows) and component-local keys (`dispatch: false`).
- Export/import or sync of a keymap; presets (e.g. "Figma keys").
- Writing overrides over MCP (§8). Custom keys on the static `/shortcuts/` page.

## 3. UX spec

### 3.1 Where it lives

- `TopBar.tsx` `mainMenuItems` (:288): submenu label "Preferences" becomes "Settings" (same icon, same items). Before the "Saved on this device only." note add `{ kind: "sub", label: "Advanced", icon: "sliders", items: [ "Customize shortcuts…" (icon keyboard), "Reset all shortcuts" (disabled when there are no custom keys) ] }`. Nested `sub` already works (Mouse or trackpad).
- "Customize shortcuts…" calls `actions.showShortcuts({ customize: true })`: opens `ShortcutsPanel` (plan 01 §3.1) with Customize on. The Accessibility item "Keyboard shortcuts" and `?` keep opening the plain list.
- Panel header gets a "Customize" toggle button (`aria-pressed`) next to the platform switch. Turning it off returns to the read-only list. Closing the panel ends any recording.

### 3.2 Customize mode

- Same rows, groups and search as the read-only panel (one row component, an `edit` prop). Search also matches custom chords because it runs on the merged map.
- Rebindable row: the `<dd>` becomes a button showing the current key(s) or "Not set", `aria-label="Change shortcut for Group, now Ctrl+G"`. Changed rows show a small "Reset" button (`aria-label="Reset Group to Ctrl+G"`) and a dot marker with visually hidden text "changed".
- Locked rows (§3.3) look as in the read-only list, with a muted "Fixed" note. Gesture rows are unchanged.
- Header in this mode: "Reset all" button (disabled with no custom keys) and a count line "3 changed". Reset all asks inline: "Reset 3 shortcuts to the defaults?" [Reset] [Cancel]. No browser `confirm()`.
- Platform switch is set to this device and disabled while Customize is on (custom keys are recorded on this keyboard). In the read-only list, the other platform shows the custom chord formatted for that platform.
- Press-a-key and Print are hidden in Customize mode.

### 3.3 What can't be rebound (row is "Fixed")

- `dispatch: false` entries, `listed: false` entries, entries without `keys`.
- `REBIND_LOCKED`: `edit.escape`, `text.finish`, `present.stop` (Esc must always get you out).

### 3.4 Record-a-key flow

1. Click the row button (or Enter/Space on it). Row shows "Press a key combo…" and hint "Esc to cancel". `aria-live="assertive"` line says the same. Capture uses `editor.keymap.intercept(fn)`; no new `keydown` listener (plan 01's source-scan test stays green). The pressed keys never run an action.
2. Lone modifier presses are ignored (keep waiting).
3. Plain Esc, Tab or Shift+Tab: cancel, nothing changes, focus stays on the row button. Pointer down outside the row, panel close, or window blur: cancel.
4. Otherwise take `eventChord(e, platform())` and run `checkOverrideChord`. Refused: stay in recording, show the reason inline (also in the live region):
   - key has no chord (Home, media keys...): "That key can't be used."
   - any chord on `escape` or `tab`; bare `enter`; bare `space` (hold-to-pan): "Esc, Tab, Enter and Space are kept for moving around."
   - `RESERVED_CHORDS`: `mod+w`, `mod+t`, `mod+n`, `mod+q` (each also with shift), `mod+r`, `mod+shift+r`, `mod+l`, `mod+h`, `mod+m`, `mod+c`, `mod+x`, `mod+v`, `mod+shift+i`, `mod+shift+j`, `mod+alt+i`, `f5`, `f11`, `f12`, `alt+f4`, and any chord with `meta` or `ctrl` tokens: "The browser uses Ctrl+W." (formatted chord).
   - action's scopes include `app` or `text` and the chord has no `mod`: "This shortcut works while you type, so it needs Ctrl." (⌘ on Mac).
5. Same chord as the action already has: end recording, no change.
6. No conflict: save, end recording, live region "Group is now Ctrl+Shift+K", focus back on the row button.
7. Conflict (§3.5).

### 3.5 Conflicts

- Check with `conflictsFor(id, chord, overrides, platform())`: this device's platform only, merged map, same scope rules as `chordConflicts` (shared scope, or either is `app`; modal scopes don't clash with `board`).
- Inline in the row, `role="group"` + live region: "Ctrl+D is used by Duplicate." Buttons [Replace] [Cancel]; focus moves to Replace; Esc = Cancel. Several clashing actions are all named.
- Replace: the new chord is saved for this action; each clashing action keeps its other shown keys and loses the clashing one (`withChordRemoved`). If none are left it becomes "Not set" (override `[]`), with its own Reset button. Live region: "Group is now Ctrl+D. Duplicate has no shortcut."
- If any clashing action is locked or not rebindable (e.g. arrows vs nudge, Esc family): no Replace. Text: "→ is used by Nudge right and can't be reassigned." [OK].
- Reset one that would clash with someone's custom key runs the same conflict prompt (the default chord is the candidate). Reset all can't clash (defaults are conflict-free by test).
- Stale conflicts on load (hand-edited storage, or a release added a default on a chord you took): nothing is changed silently. The custom key wins at dispatch (§6.2), the clashing rows get a warning marker "Also set for: Duplicate", and one toast per session: "2 custom shortcuts clash with other keys. Open Settings > Advanced." (`editor.toast`).

### 3.6 A11y, touch, motion

- All controls are real buttons; focus order row button, Reset. Recording announces start, refusal, result. Focus returns to the row button after every outcome. Markers have text, not color only. High contrast: reuse `kbd` rules from plan 01.
- Touch: Customize is available (iPad with keyboard). On `(pointer: coarse)` the recording hint adds "Needs a hardware keyboard."; Cancel is a visible button in the row while recording, so there is always a pointer way out.
- No animation. Nothing board-side changes; nothing enters Yjs or the undo stack.

## 4. Decisions on open questions

1. Settings home: rename the "Preferences" submenu to "Settings", add "Advanced". No new dialog or route.
2. One chord per action; setting it drops that action's other defaults and aliases. Storage is already a list, so "add a second key" can come later.
3. Replace removes one chord from the other action, not all of them.
4. `text`-scoped actions follow the `app` rule (must keep `mod`): their keys fire inside the text editor, so a bare letter would eat typing.
5. Conflicts are per device platform. `chordConflicts` gets an optional platform list; the default (both) is unchanged for the registry test.
6. Overrides keep the entry's `match` mode only when every override chord is one of its default chords; a newly recorded chord uses the default mode, which is what `eventChord` produces for.
7. Storage is its own key (`ob:keys`), like `ob:toolbar`, not a field of `ob:prefs` (`parsePrefs` is flat booleans; the keymap needs its own validation and version).
8. Unknown ids in storage are dropped on the next write, not on load-only, so a rollback doesn't lose data needlessly. Ids are never renamed (plan 01 rule).
9. Reserved list is a fixed constant. Browser-reserved keys differ by browser; we refuse the well-known ones and accept that a few others may still not arrive.
10. MCP: read-only note, no write tool (§8).

## 5. Dependencies and conflicts

- Needs plan 01 PR-A (merged: registry, dispatcher, `setKeyOverrides`) and PR-B (`ShortcutsPanel`, `list_shortcuts`). Do not build on `ShortcutsDialog` (Shortcuts.tsx today is still the modal). Steps 6.1 to 6.3 have no UI and can merge before PR-B; 6.4 on wait for it.
- `packages/schema/src/keymap.ts`: append one banner section at the end ("Overrides, owner: plan 01b"). Only two edits outside it: the `chordConflicts` signature and pulling the modifier list out of `eventChord`. Still zero imports.
- Plans 02 to 11 keep adding entries; nothing here lists ids except `REBIND_LOCKED`. A new default that lands on a reserved chord is caught by a test (§9).
- Plan 09 `registerShortcutSection` rows are not registry entries: shown "Fixed". Plan 11 (tutorial) must read keys through `kbd(id)` so its text follows custom keys.
- TopBar label change: grep tests and docs for "Preferences" before renaming (none in `apps/web/src` outside TopBar.tsx today).

## 6. Implementation, file by file

### 6.1 `packages/schema/src/keymap.ts`

```ts
export function chordConflicts(map?: readonly KeyBinding[], platforms?: readonly KeyPlatform[]): Array<[string, string, string]>; // default ["mac","other"]
export function isLoneModifier(e: KeyEventLike): boolean;            // list moved out of eventChord

// ---- Overrides (owner: plan 01b) ----
/** id -> chords. [] = unbound on purpose. Missing = default. */
export type KeyOverrideMap = Readonly<Record<string, readonly string[]>>;
export const KEY_OVERRIDES_VERSION = 1;
export const MAX_OVERRIDE_CHORDS = 4;
export const REBIND_LOCKED: ReadonlySet<string>;                     // edit.escape, text.finish, present.stop
export const RESERVED_CHORDS: readonly string[];                     // §3.4
export function canRebind(b: KeyBinding): boolean;                   // dispatched, listed, has keys, not locked
export type ChordRefusal = "locked" | "bad-chord" | "kept-key" | "reserved" | "needs-mod";
export function checkOverrideChord(b: KeyBinding, chord: string): ChordRefusal | null;
export interface DroppedOverride { id: string; chord?: string; reason: ChordRefusal | "unknown-id" | "bad-shape" }
export function sanitizeOverrides(raw: unknown, map?: readonly KeyBinding[]): { overrides: KeyOverrideMap; dropped: DroppedOverride[] };
export function applyOverrides(o: KeyOverrideMap, map?: readonly KeyBinding[]): readonly KeyBinding[];
export function overrideConflicts(o: KeyOverrideMap, p: KeyPlatform, map?: readonly KeyBinding[]): Array<[string, string, string]>;
export interface ChordClash { id: string; label: string; chord: string; canReplace: boolean }
export function conflictsFor(id: string, chord: string, o: KeyOverrideMap, p: KeyPlatform, map?: readonly KeyBinding[]): ChordClash[];
/** Shown chords of an effective entry without `chord` (compared normalized). For Replace. */
export function withChordRemoved(b: KeyBinding, chord: string, p: KeyPlatform): string[];
```

Rules:
- `checkOverrideChord`: `!canRebind(b)` → locked; `parseChord` throws → bad-chord; key `escape`/`tab`, or exactly `enter`/`space` → kept-key; in `RESERVED_CHORDS` or has `ctrl`/`meta` → reserved; scopes include `app` or `text` and no `mod` → needs-mod.
- `sanitizeOverrides`: accepts only a plain object. Per id: unknown id → dropped; value not an array of strings → bad-shape; `[]` kept (unbound) only if `canRebind`; otherwise filter by `checkOverrideChord`, dedupe, cap at `MAX_OVERRIDE_CHORDS`; a non-empty list with nothing valid drops the entry (default stays, as today). Never throws.
- `applyOverrides`: for overridden entries returns `{ ...b, keys: o[id], mac: undefined, aliases: undefined, match: keep-or-undefined (§4.6) }`; others by identity.
- `overrideConflicts` = `chordConflicts(applyOverrides(o, map), [p])`. `conflictsFor` = same with `{...o, [id]: [chord]}`, filtered to pairs containing `id`; `canReplace = canRebind(other)`.

### 6.2 `apps/web/src/app/engine/keymap.ts`

```ts
export function setKeyOverrides(o: unknown): DroppedOverride[];      // sanitizeOverrides, then store + notify
export function effectiveKeymap(): readonly KeyBinding[];            // applyOverrides(overrides), cached per overridesVersion
export function keyOverrideConflicts(): Array<[string, string, string]>; // overrideConflicts(overrides, platform()), cached
export function isRebound(id: ActionId): boolean;
```
- `withOverride` and `buildIndex` read from `effectiveKeymap()` (one merge path; `dispatch: false` can no longer get an override because sanitize drops it).
- `buildIndex`: within each scope, candidates of overridden entries go before default ones, so on a stale clash the custom key wins. Unbound entries add no candidates.
- `kbd`/`ariaKbd`: return `undefined` for unbound actions. Check the six callers (Toolbar, TopBar, ContextMenu, Comments, CollabBar, CommonSection) render no dangling " · " or empty `aria-keyshortcuts`.

### 6.3 `apps/web/src/app/prefs/keyOverrides.ts` (new; same shape as `toolbarLayout.ts`)

```ts
export const KEYS_KEY = "ob:keys";
export function parseKeyOverrides(raw: string | null | undefined): KeyOverrideMap;
export class KeyOverridesStore {
  constructor(storage?: Storage | null);              // load, sanitize, setKeyOverrides
  get(): KeyOverrideMap;
  rebind(id: ActionId, chord: string, replace?: readonly string[]): void; // sets [chord]; removes it from each id in `replace`
  reset(id: ActionId): void;
  resetAll(): void;
  count(): number;
  subscribe(l: () => void): () => void;
}
export const keyOverridesStore: KeyOverridesStore;
export function useKeyOverrides(): KeyOverrideMap;    // useSyncExternalStore
```
- Every write: build next map → `sanitizeOverrides` → `setItem` in try/catch (quota or blocked: keep for the session) → `setKeyOverrides` → notify. An override equal to the entry's defaults is deleted, not stored.
- `window.addEventListener("storage")` for `KEYS_KEY`: reload so two tabs agree (pattern: `store/library.ts:51`).
- Import the module from `App.tsx` so it loads with the board bundle only (landing page untouched).

### 6.4 `apps/web/src/app/ui/useEditor.ts`

`export function useKeymapVersion(): number` (subscribes to `onKeyOverridesChange`). Call it in every component that renders `kbd()`/`ariaKbd()` so labels update live.

### 6.5 `apps/web/src/app/ui/Shortcuts.tsx` + `ShortcutRebind.tsx` (new)

- `ShortcutsPanel({ editor, onClose, focusGroup?, customize? })`. Lists come from `listShortcuts(p, effectiveKeymap())` / `searchKeymap(q, p, opts, effectiveKeymap())` in both modes.
- Row component gains `edit?: { rebound: boolean; fixed: boolean; clash?: string[] }` and renders `<RebindCell>` instead of the `<kbd>` list.
- `ShortcutRebind.tsx`: `RebindCell({ editor, id, row })` with a small state machine `idle | recording | refused(reason) | conflict(chord, clashes)`; uses `editor.keymap.intercept`, `eventChord`, `isLoneModifier`, `checkOverrideChord`, `conflictsFor`, `keyOverridesStore`. Release the interceptor in the effect cleanup. Text via React children only.
- `app.css`: `.ob-kb-edit`, `.ob-kb-rec`, `.ob-kb-msg`, `.ob-kb-changed` next to plan 01's `.ob-kb-panel` rules. No new popup class, so the solid-popup test lists don't change.

### 6.6 `TopBar.tsx`, `App.tsx`

- TopBar: §3.1 menu changes; `MenuActions.showShortcuts(opts?: { group?: KeyGroup; customize?: boolean })`; "Reset all shortcuts" calls `keyOverridesStore.resetAll()` then `editor.toast("Shortcuts reset")`.
- App: `shortcuts` state carries `customize`; on mount, if `keyOverrideConflicts().length`, show the §3.5 toast once.

## 7. Data

- Key `ob:keys` (localStorage, per browser profile). Value: `{ "v": 1, "keys": { "arrange.group": ["mod+shift+k"], "edit.duplicate": [] } }`. Chords use the registry grammar; `mod` keeps them meaningful if the profile moves between Mac and PC.
- Load: bad JSON, non-object, or `v !== 1` → no overrides, and the stored value is left alone until the next write. Then `sanitizeOverrides` (§6.1). Conflicts are reported, not repaired.
- Versioning: bump `KEY_OVERRIDES_VERSION` only for a shape change, with a migration in `parseKeyOverrides`. New or removed registry ids need no bump.
- Size is bounded by the registry (ids × 4 chords). Nothing is sent anywhere; no CSP change.

## 8. MCP parity

- No tool writes or reads overrides. They live in one browser's localStorage, not in the Y.Doc; the MCP server joins boards as a peer and has no channel to a person's device settings. Adding one would mean syncing personal settings through the board, which `prefs.ts` rules out ("one person's settings don't change what others see"). Same call as `toolbarLayout.ts`.
- `list_shortcuts` (plan 01 §8) keeps returning defaults. Change: output gains `note: "Default keys. People can change keys on their own device (Settings > Advanced), so theirs may differ."`, rows gain `customizable: boolean` (`canRebind`), and the description says "default keys". README row updated. With tests (§9).

## 9. Tests

`packages/schema/src/keymap.test.ts`:
- "canRebind is false for dispatch:false, listed:false, gesture and locked entries"
- "checkOverrideChord refuses a bare key for app and text scopes"
- "checkOverrideChord refuses escape, tab, bare enter and bare space"
- "checkOverrideChord refuses reserved browser chords and ctrl/meta tokens"
- "no default chord of a rebindable entry is reserved"
- "sanitizeOverrides drops unknown ids, bad shapes and bad chords, and never throws" (table incl. `null`, arrays, numbers, `__proto__`)
- "sanitizeOverrides keeps [] as unbound and drops an all-invalid list"
- "applyOverrides replaces keys, mac and aliases; keeps match only for default chords"
- "overrideConflicts reports a custom chord that lands on another action"
- "conflictsFor ignores other scopes and marks locked actions as not replaceable"
- "chordConflicts with one platform only reports that platform"
- "withChordRemoved keeps the other shown keys"
- "a recorded chord matches the event it came from" (table of events × both platforms: `matchChord(e, eventChord(e, p)!, p)`)

`apps/web/src/app/engine/keymap.test.ts`:
- "an app-scoped override without mod is dropped and the default still fires from an input"
- "a text-scoped override without mod never fires while typing"
- "dispatch:false ids can't be overridden"
- "an unbound action has no key, no kbd label, and its handler still runs from run(id)"
- "on a stale clash the custom key wins and keyOverrideConflicts lists the pair"
- "overrides change kbd and ariaKbd on both platforms"

`apps/web/src/app/prefs/keyOverrides.test.ts` (new):
- "loads, sanitizes and applies stored overrides"; "ignores bad JSON and unknown versions without overwriting them"
- "rebind stores one chord and removes it from replaced actions"; "an override equal to the default is not stored"
- "reset and resetAll restore defaults"; "storage failure keeps the change for the session"; "a storage event from another tab reloads"

`apps/web/src/app/ui/Shortcuts.test.tsx`:
- "Customize shows a change button only on rebindable rows"
- "recording saves the pressed chord and does not run its action"
- "Esc and Tab cancel recording"; "a lone modifier keeps recording"
- "a refused key shows the reason and keeps recording"
- "a conflict names the other action; Replace moves the key; Cancel changes nothing"
- "a clash with a fixed action offers no Replace"
- "Reset row and Reset all restore defaults"; "search finds a custom chord"
- "menu and toolbar labels follow a rebind" (render TopBar item after `rebind`)

`packages/mcp` (plan 01's `list_shortcuts` test file):
- "list_shortcuts returns default keys with the per-device note"; "rows mark customizable entries"

## 10. Acceptance criteria

- Main menu > Settings > Advanced > Customize shortcuts… opens the panel in Customize mode.
- Rebinding Group to a free combo works at once, survives reload, and shows in the panel, menus, tooltips and `aria-keyshortcuts`.
- A taken combo names the other action; Replace and Cancel behave as in §3.5; no silent reassignment anywhere, including on load.
- Refused keys (§3.4) can't be saved through the UI or by editing localStorage.
- Save/Bold-type shortcuts can't lose Ctrl/Cmd; typing in a text field or sticky never triggers a custom shortcut.
- Reset one and Reset all return to defaults; with no overrides the app behaves exactly as before (plan 01 dispatch-table test unchanged).
- A second device or browser profile is unaffected; other people on the board are unaffected; no Yjs writes.
- Whole flow works with keyboard only and with a screen reader's announcements.
- `npm run typecheck && npm test && npm run build` passes; landing bundle does not include the keymap store.

## 11. Risks

- Browser-reserved keys vary; a saved combo may never reach the page. Mitigation: fixed refuse list, Reset per row.
- `intercept` swallows every key while recording. Mitigation: Esc/Tab/pointer/blur all cancel; interceptor released in effect cleanup and on panel close; test for each exit.
- Dropping `match` on a custom chord can behave differently on non-Latin or AltGr layouts. Mitigation: the round-trip test (`eventChord` → `matchChord`); `alt` chords match by physical key.
- A later release adds a default that clashes with someone's custom key. Mitigation: custom key wins, row warning plus one toast.
- Parallel work on `Shortcuts.tsx` (plan 01 PR-B) and `keymap.ts`. Mitigation: UI steps wait for PR-B; schema changes live in one appended section.
- Help text elsewhere (FAQ, tutorial copy, static page) names default keys. Mitigation: tutorial reads `kbd(id)`; static page states "default keys".
