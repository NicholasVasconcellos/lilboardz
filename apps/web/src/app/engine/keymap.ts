/**
 * The single keyboard dispatcher for board-level shortcuts.
 *
 * Every chord comes from the registry in packages/schema/src/keymap.ts. Engine
 * handlers live in keymapHandlers.ts; React components register theirs with
 * useAction (ui/useEditor.ts). No other keydown listener handles board actions.
 *
 * Scopes, in the order they are checked:
 *  - modal scopes (pushScope, latest first) and "app": window capture phase.
 *    Modal scopes skip typing targets; "app" runs for any target.
 *  - "board": the editor's bubble listener, after its target rules.
 *  - "text": the board text editor's own keydown handler.
 */
import {
  KEYMAP,
  allChordsOf,
  matchChord,
  scopesOf,
  ariaKeyshortcuts,
  chordsOf,
  formatChord,
  getBinding,
  applyOverrides,
  overrideConflicts,
  sanitizeOverrides,
  type DroppedOverride,
  type KeyOverrideMap,
  type ActionId,
  type KeyBinding,
  type KeyPlatform,
  type KeyScope,
} from "@open-board/schema/keymap";
import type { Editor } from "./editor";
import { platform } from "./platform";

export interface KeyContext {
  editor: Editor;
  /** null when run without a key (menus, tutorial). */
  event: KeyboardEvent | null;
  id: ActionId;
  chord: string;
}
/** Return false to say "not handled": no preventDefault, dispatch moves on. */
export type KeyHandler = (ctx: KeyContext) => boolean | void;
export type ModalScope = Exclude<KeyScope, "app" | "board" | "text">;

// ---------------------------------------------------------------------------
// Per-device chord overrides (plan 01b). Filled by prefs/keyOverrides.ts.
// ---------------------------------------------------------------------------
let overrides: KeyOverrideMap = {};
let overridesVersion = 0;
const overrideListeners = new Set<() => void>();
let merged: { v: number; map: readonly KeyBinding[]; byId: Map<string, KeyBinding> } | null = null;
let clashes: { v: number; p: KeyPlatform; list: Array<[string, string, string]> } | null = null;

/**
 * Replace the chord overrides. Input is cleaned with sanitizeOverrides: unknown or
 * locked ids, bad chords, reserved combos and app/text keys without mod are dropped.
 * Returns what was dropped.
 */
export function setKeyOverrides(o: unknown): DroppedOverride[] {
  const { overrides: clean, dropped } = sanitizeOverrides(o);
  overrides = clean;
  overridesVersion++;
  for (const fn of overrideListeners) fn();
  return dropped;
}
export function keyOverrides(): KeyOverrideMap {
  return overrides;
}
/** Bumps on every overrides change (for React subscriptions). */
export function keyOverridesVersion(): number {
  return overridesVersion;
}
export function onKeyOverridesChange(fn: () => void): () => void {
  overrideListeners.add(fn);
  return () => overrideListeners.delete(fn);
}

/** The registry with this device's overrides applied. */
export function effectiveKeymap(): readonly KeyBinding[] {
  if (!merged || merged.v !== overridesVersion) {
    const map = applyOverrides(overrides);
    merged = { v: overridesVersion, map, byId: new Map(map.map((b) => [b.id, b])) };
  }
  return merged.map;
}

/** Clashes caused by overrides on this device's platform. */
export function keyOverrideConflicts(): Array<[string, string, string]> {
  const p = platform();
  if (!clashes || clashes.v !== overridesVersion || clashes.p !== p) {
    clashes = { v: overridesVersion, p, list: overrideConflicts(overrides, p) };
  }
  return clashes.list;
}

export function isRebound(id: ActionId): boolean {
  return Object.prototype.hasOwnProperty.call(overrides, id);
}

/** Registry entry with any override applied. */
export function effectiveBinding(id: ActionId): KeyBinding {
  effectiveKeymap();
  return merged!.byId.get(id) ?? getBinding(id);
}

/** First shown chord of an action, formatted for this platform (glyphs on Mac). Undefined when unbound. */
export function kbd(id: ActionId): string | undefined {
  const c = chordsOf(effectiveBinding(id), platform())[0];
  return c ? formatChord(c, platform()) : undefined;
}

/** "Label · Ctrl+G", or just "Label" when the action has no key. */
export function withKey(label: string, id: ActionId): string {
  const k = kbd(id);
  return k ? `${label} · ${k}` : label;
}

/** aria-keyshortcuts value of an action's first chord. */
export function ariaKbd(id: ActionId): string | undefined {
  const c = chordsOf(effectiveBinding(id), platform())[0];
  return c ? ariaKeyshortcuts(c, platform()) : undefined;
}

interface Candidate {
  id: ActionId;
  chord: string;
  binding: KeyBinding;
}
type Index = Map<KeyScope, Candidate[]>;

function buildIndex(p: KeyPlatform): Index {
  const idx: Index = new Map();
  // Overridden entries first, so on a stale clash the custom key wins.
  const map = effectiveKeymap();
  const ordered = [...map.filter((b) => isRebound(b.id as ActionId)), ...map.filter((b) => !isRebound(b.id as ActionId))];
  for (const b of ordered) {
    if (b.dispatch === false) continue;
    for (const chord of allChordsOf(b, p)) {
      for (const s of scopesOf(b)) {
        let list = idx.get(s);
        if (!list) idx.set(s, (list = []));
        list.push({ id: b.id as ActionId, chord, binding: b });
      }
    }
  }
  return idx;
}

/** True for inputs, textareas, selects and contenteditable elements. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable || el.tagName === "SELECT";
}

export class KeymapDispatcher {
  private handlers = new Map<ActionId, KeyHandler[]>();
  private scopes: ModalScope[] = [];
  private interceptor: ((e: KeyboardEvent) => void) | null = null;
  private index: { p: KeyPlatform; v: number; idx: Index } | null = null;

  constructor(
    private readonly editor: Editor,
    private readonly getPlatform: () => KeyPlatform = platform,
  ) {}

  private table(): Index {
    const p = this.getPlatform();
    if (!this.index || this.index.p !== p || this.index.v !== overridesVersion) {
      this.index = { p, v: overridesVersion, idx: buildIndex(p) };
    }
    return this.index.idx;
  }

  /** Add a handler for an action. Latest registration wins; returns an unregister function. */
  register(id: ActionId, handler: KeyHandler): () => void {
    let list = this.handlers.get(id);
    if (!list) this.handlers.set(id, (list = []));
    list.push(handler);
    return () => {
      const l = this.handlers.get(id);
      const i = l ? l.lastIndexOf(handler) : -1;
      if (l && i >= 0) l.splice(i, 1);
    };
  }

  registerAll(handlers: Partial<Record<ActionId, KeyHandler>>): () => void {
    const offs = Object.entries(handlers).map(([id, h]) => this.register(id as ActionId, h as KeyHandler));
    return () => offs.forEach((f) => f());
  }

  /** Turn a modal scope on. Latest pushed is checked first. Returns a pop function. */
  pushScope(scope: ModalScope): () => void {
    this.scopes.push(scope);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const i = this.scopes.lastIndexOf(scope);
      if (i >= 0) this.scopes.splice(i, 1);
    };
  }

  hasScope(scope: ModalScope): boolean {
    return this.scopes.includes(scope);
  }

  /** While set, every keydown goes to fn and nothing is dispatched. Returns a release function. */
  intercept(fn: (e: KeyboardEvent) => void): () => void {
    this.interceptor = fn;
    return () => {
      if (this.interceptor === fn) this.interceptor = null;
    };
  }

  /** Capture-phase entry: modal scopes, then "app". */
  dispatchCapture(e: KeyboardEvent): boolean {
    if (this.runIntercept(e)) return true;
    const order: KeyScope[] = [];
    if (!isTypingTarget(e.target)) {
      for (let i = this.scopes.length - 1; i >= 0; i--) order.push(this.scopes[i]!);
      // A flow play-through outranks every other modal scope (e.g. presenting), whatever the push order.
      order.sort((a, b) => Number(b === "flow") - Number(a === "flow"));
    }
    order.push("app");
    const done = this.dispatchIn(order, e);
    if (done) e.stopImmediatePropagation();
    return done;
  }

  /** Bubble-phase entry: "board". Caller has already applied the target rules. */
  dispatchBoard(e: KeyboardEvent): boolean {
    if (this.runIntercept(e)) return true;
    return this.dispatchIn(["board"], e);
  }

  /** Called by TextEditor.onKeyDown: "text". */
  dispatchText(e: KeyboardEvent): boolean {
    if (this.runIntercept(e)) return true;
    return this.dispatchIn(["text"], e);
  }

  /** Ids bound to this event in any scope, ignoring handlers (press-a-key mode). */
  resolve(e: KeyboardEvent): ActionId[] {
    const p = this.getPlatform();
    const out: ActionId[] = [];
    for (const list of this.table().values()) {
      for (const c of list) {
        if (!out.includes(c.id) && matchChord(e, c.chord, p, c.binding.match)) out.push(c.id);
      }
    }
    return out;
  }

  /** Dispatched ids with no handler right now (tests). */
  unhandled(): ActionId[] {
    const out: ActionId[] = [];
    for (const b of KEYMAP as readonly KeyBinding[]) {
      if (b.dispatch === false) continue;
      if (!this.handlers.get(b.id as ActionId)?.length) out.push(b.id as ActionId);
    }
    return out;
  }

  /** Run an action's handler without a key event (menus, tutorial). */
  run(id: ActionId): boolean {
    const h = this.latest(id);
    if (!h) return false;
    return h({ editor: this.editor, event: null, id, chord: "" }) !== false;
  }

  private latest(id: ActionId): KeyHandler | undefined {
    const l = this.handlers.get(id);
    return l?.[l.length - 1];
  }

  private runIntercept(e: KeyboardEvent): boolean {
    if (!this.interceptor) return false;
    const fn = this.interceptor;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn(e);
    return true;
  }

  private dispatchIn(scopes: readonly KeyScope[], e: KeyboardEvent): boolean {
    const p = this.getPlatform();
    const idx = this.table();
    for (const s of scopes) {
      for (const c of idx.get(s) ?? []) {
        if (!matchChord(e, c.chord, p, c.binding.match)) continue;
        if (c.binding.repeat === false && e.repeat) {
          // Held toggle: swallow the repeat so it doesn't type or scroll.
          if (this.latest(c.id)) {
            if (c.binding.preventDefault !== false) e.preventDefault();
            return true;
          }
          continue;
        }
        const h = this.latest(c.id);
        if (!h) continue;
        if (h({ editor: this.editor, event: e, id: c.id, chord: c.chord }) === false) continue;
        if (c.binding.preventDefault !== false) e.preventDefault();
        return true;
      }
    }
    return false;
  }
}
