/**
 * Text editing overlay: one <textarea> positioned over the shape with a CSS
 * transform that follows the camera. Board text only ever goes into
 * `textarea.value` (never innerHTML).
 */
import { polylineMid } from "./arrows";
import type { ShapeOf, ShapeRecord } from "@open-board/schema";
import * as Y from "yjs";
import type { UndoStep } from "../store";
import type { Box } from "./camera";
import type { Editor } from "./editor";
import { boxCenter, rotateAround } from "./geom";
import { geoLayout, geoTextBox, stickyLayout, textPaint } from "./render";
import { FRAME_TITLE, PLAIN, textStyleOf, type TextStyle } from "./textStyle";
import { frameLabelBox, frameLabelPx, textLayoutFor, TEXT_PAD } from "./shapes";
import { layoutText } from "./text";
import { mapOffset, MAX_SEEN, merge3, pickBase } from "./textMerge";
import { FONT_SIZE, FRAME_LABEL, INK, PALETTE, swatch, STICKY_PADDING, STICKY_SIZE } from "./theme";

const MAX_TEXT = 20_000;
/** Recorded `props` items per edit (exact merge bases). */
const MAX_ITEMS = 64;

interface ItemId {
  client: number;
  clock: number;
}
interface PropsItem {
  id: ItemId;
  origin: ItemId | null;
  left: PropsItem | null;
  content?: { arr?: unknown[] };
}
const itemKey = (i: ItemId) => `${i.client}:${i.clock}`;
/** The text field of a `props` item, if its content hasn't been garbage collected. */
function propsText(it: PropsItem, f: string): string | undefined {
  const props = it.content?.arr?.[0];
  const v = props && typeof props === "object" ? (props as Record<string, unknown>)[f] : undefined;
  return typeof v === "string" ? v : undefined;
}

export class TextEditor {
  editingId: string | null = null;
  readonly el: HTMLTextAreaElement;
  /** Undo step that typing folds into. */
  private step: UndoStep = { base: 0 };
  /** True when the shape was created in `step` (so an empty result undoes the creation). */
  private isNew = false;
  private stopping = false;
  private startedAt = 0;
  /** Versions of the text seen during this edit (ours and remote): fallback merge base candidates. */
  private seen: string[] = [];
  /** Text of each `props` write seen during this edit, by Yjs item id: exact merge bases. */
  private byItem = new Map<string, string>();
  /** An IME composition is in progress in the textarea. */
  composing = false;
  private remotePending = false;
  /** We have typing that no remote value has shown back to us yet (matters only when the exact base is unknown). */
  private dirty = false;

  constructor(private editor: Editor, container: HTMLElement) {
    const el = document.createElement("textarea");
    el.className = "ob-text-editor";
    el.spellcheck = true;
    el.setAttribute("aria-label", "Edit text");
    el.style.display = "none";
    el.addEventListener("input", this.onInput);
    el.addEventListener("keydown", this.onKeyDown);
    el.addEventListener("compositionstart", () => {
      this.composing = true;
    });
    el.addEventListener("compositionend", () => {
      this.composing = false;
      if (this.remotePending) this.remoteChanged();
    });
    el.addEventListener("blur", () => {
      if (performance.now() - this.startedAt > 200) this.stop();
    });
    container.appendChild(el);
    this.el = el;
  }

  private field(s: ShapeRecord): "text" | "name" | null {
    if (s.type === "frame") return "name";
    if (s.type === "sticky" || s.type === "text" || s.type === "geo" || s.type === "arrow") return "text";
    return null;
  }

  /**
   * Begin editing. Pass `createdIn` when the shape was just created in that undo
   * step: typing folds into it, and leaving a text box empty undoes the creation.
   */
  start(id: string, selectAll = false, createdIn?: UndoStep) {
    const s = this.editor.store.getShape(id);
    if (!s || s.isLocked) return;
    const f = this.field(s);
    if (!f) return;
    if (this.editingId) this.stop();
    this.editor.stopFlow();
    this.editingId = id;
    this.startedAt = performance.now();
    this.isNew = !!createdIn;
    this.step = createdIn ?? this.editor.store.beginStep();
    const props = s.props as Record<string, unknown>;
    this.el.value = String(props[f] ?? "");
    this.seen = [this.el.value];
    this.byItem.clear();
    this.noteItem(id, this.el.value);
    this.remotePending = false;
    this.dirty = false;
    this.el.maxLength = f === "name" ? 200 : MAX_TEXT;
    this.el.style.display = "block";
    this.sync();
    const focus = () => {
      if (this.editingId !== id) return;
      this.el.focus({ preventScroll: true });
      if (selectAll) this.el.select();
      else this.el.setSelectionRange(this.el.value.length, this.el.value.length);
    };
    focus();
    // A click that started this edit may still move focus; claim it back.
    requestAnimationFrame(() => {
      if (document.activeElement !== this.el) focus();
    });
    this.editor.requestRender();
    this.editor.emitUi();
  }

  stop() {
    if (!this.editingId || this.stopping) return;
    this.stopping = true;
    const id = this.editingId;
    this.editingId = null;
    const s = this.editor.store.getShape(id);
    if (s?.type === "text" && !s.props.text.trim()) {
      // A new empty box leaves no undo step at all; an emptied old one is
      // deleted as part of the same step as the edit.
      if (this.isNew) this.editor.store.rollbackStep(this.step);
      else this.editor.store.delete([id], { merge: this.step });
    }
    this.el.style.display = "none";
    this.editor.buildEditStopped();
    if (document.activeElement === this.el) this.editor.overlayCanvas.focus({ preventScroll: true });
    this.stopping = false;
    this.editor.requestRender();
    this.editor.emitUi();
  }

  private onInput = () => {
    const id = this.editingId;
    if (!id) return;
    const s = this.editor.store.getShape(id);
    if (!s) return this.stop();
    const f = this.field(s)!;
    const value = this.el.value.slice(0, f === "name" ? 200 : MAX_TEXT);
    this.remember(value);
    this.dirty = true;
    this.editor.store.update(id, { props: { [f]: value } }, { merge: this.step });
    this.noteItem(id, value);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    // Keep plain keys inside the text box; let app shortcuts (Ctrl/Cmd+S...)
    // reach window listeners. The editor ignores keys from typing targets.
    if (!(e.ctrlKey || e.metaKey) || e.key === "Enter") e.stopPropagation();
    // Mid-IME composition, keys (Esc, Enter, Ctrl+B...) belong to the IME.
    if (this.composing || e.isComposing) return;
    // Text-scope shortcuts (finish, next sticky, bold...) live in the keymap registry.
    this.editor.keymap.dispatchText(e);
  };

  /** Stop editing (Esc, Cmd/Ctrl+Enter, Enter on a frame name). */
  finish() {
    this.stop();
  }

  /** While editing a sticky: a new note beside it (1 right, -1 left), same color, and edit it. */
  nextSticky(dir: 1 | -1) {
    const id = this.editingId;
    const s = id ? this.editor.store.getShape(id) : null;
    if (s?.type !== "sticky") return;
    this.stop();
    const g = this.editor.geom(s);
    const dx = (s.props.w + 20) * dir;
    const c = boxCenter(g.box);
    const step = this.editor.store.beginStep();
    const next = this.editor.createSticky({ x: c.x + dx, y: c.y }, s.props.color);
    this.editor.setSelection([next.id]);
    this.start(next.id, false, step);
  }

  /**
   * The stored text changed under us (another person, or an agent).
   *
   * Merge their change with the textarea so neither side loses typing, keep
   * the caret in place, and write the result back if it differs.
   *
   * The merge base is exact when we can get it: every write of the `props`
   * value is a Yjs map item whose `origin` is the item the writer replaced, so
   * the text they started from is the one we recorded for that item. Only when
   * that item is unknown do we guess with pickBase, and then only while we
   * have typing not yet seen in a remote value; otherwise we take theirs as
   * is. Writing a guessed merge back with nothing new of ours in it is how two
   * peers echo each other's conflicts and grow the text. With the exact base,
   * a merge with nothing new of ours equals their value, so nothing is
   * written. Conflicts resolve the same way on every peer (merge3).
   */
  remoteChanged() {
    const id = this.editingId;
    if (!id) return;
    const s = this.editor.store.getShape(id);
    if (!s) return; // deleted: sync() stops editing
    if (this.composing) {
      // Don't touch the textarea mid-IME composition; merge when it ends.
      this.remotePending = true;
      return;
    }
    this.remotePending = false;
    const f = this.field(s)!;
    const max = f === "name" ? 200 : MAX_TEXT;
    const remote = String((s.props as Record<string, unknown>)[f] ?? "");
    const local = this.el.value;
    const item = this.propsItem(id);
    this.harvest(item, f);
    const known = item?.origin ? this.byItem.get(itemKey(item.origin)) ?? this.itemText(item.origin, f) : undefined;
    if (item) this.byItem.set(itemKey(item.id), remote);
    let merged: string;
    if (known !== undefined) merged = merge3(known, local, remote).slice(0, max);
    else merged = this.dirty ? merge3(pickBase(this.seen, remote), local, remote).slice(0, max) : remote;
    if (merged === remote) this.dirty = false;
    this.remember(remote);
    this.remember(merged);
    if (merged !== local) {
      const { selectionStart: a, selectionEnd: b, selectionDirection: dir } = this.el;
      const focused = document.activeElement === this.el;
      this.el.value = merged;
      if (focused) this.el.setSelectionRange(mapOffset(local, merged, a), mapOffset(local, merged, b), dir ?? undefined);
    }
    if (merged !== remote) {
      this.editor.store.update(id, { props: { [f]: merged } }, { merge: this.step });
      this.noteItem(id, merged);
    }
  }

  /** The Yjs map item holding the shape's current `props` (y.js internals: YMap._map, Item.id/origin/left/content). */
  private propsItem(id: string): PropsItem | null {
    const ymap = this.editor.store.records.get(id) as unknown as { _map?: Map<string, PropsItem> } | undefined;
    return ymap?._map?.get("props") ?? null;
  }

  /**
   * Record the text of older `props` items that still hold content. A write
   * that lost a concurrent conflict is deleted as it arrives (no event shows
   * it), but someone else may have built on it; its content stays readable
   * until the transaction that brought it ends.
   */
  private harvest(item: PropsItem | null, f: string) {
    let it = item?.left ?? null;
    for (let n = 0; it && n < 32; n++, it = it.left) {
      const k = itemKey(it.id);
      if (this.byItem.has(k)) continue;
      const v = propsText(it, f);
      if (v !== undefined) this.byItem.set(k, v);
    }
    while (this.byItem.size > MAX_ITEMS) this.byItem.delete(this.byItem.keys().next().value!);
  }

  /**
   * Text of a `props` item still in the Yjs store. Items replaced in the
   * current transaction are not garbage collected until it ends, so this finds
   * bases that arrived together with the write on top of them.
   */
  private itemText(origin: ItemId, f: string): string | undefined {
    try {
      return propsText(Y.getItem(this.editor.store.doc.store, Y.createID(origin.client, origin.clock)) as PropsItem, f);
    } catch {
      /* not in the store */
    }
    return undefined;
  }

  private noteItem(id: string, text: string) {
    const item = this.propsItem(id);
    if (!item) return;
    this.byItem.set(itemKey(item.id), text);
    if (this.byItem.size > MAX_ITEMS) this.byItem.delete(this.byItem.keys().next().value!);
  }

  private remember(v: string) {
    if (this.seen[this.seen.length - 1] === v) return;
    this.seen.push(v);
    if (this.seen.length > MAX_SEEN) this.seen.shift();
  }

  /** Layout of the edit area for a shape, in page units. */
  private area(s: ShapeRecord): { box: Box; rotBox: Box; rotation: number; font: number; align: string; color: string; vpad: number; wrap: boolean; st?: TextStyle } {
    const z = this.editor.camera.z;
    const g = this.editor.geom(s);
    const rotation = g.rotation;
    const alignOf = (a: string) => (a === "start" ? "left" : a === "end" ? "right" : "center");
    switch (s.type) {
      case "sticky": {
        const l = stickyLayout(s);
        const box = { x: s.x + STICKY_PADDING, y: s.y + STICKY_PADDING, w: s.props.w - STICKY_PADDING * 2, h: s.props.h - STICKY_PADDING * 2 };
        return { box, rotBox: g.box, rotation, font: l.fontSize, align: alignOf(s.props.align), color: textPaint(s).color, vpad: Math.max(0, (box.h - l.height) / 2), wrap: true, st: textStyleOf(s.props, "sticky") };
      }
      case "geo": {
        const l = geoLayout(s);
        const box = geoTextBox(s);
        return { box, rotBox: g.box, rotation, font: l.fontSize, align: alignOf(s.props.align), color: textPaint(s).color, vpad: Math.max(0, (box.h - Math.max(l.height, l.lineHeight)) / 2), wrap: true, st: textStyleOf(s.props, "geo") };
      }
      case "text": {
        const l = textLayoutFor(s);
        const box = { x: g.box.x + TEXT_PAD, y: g.box.y + TEXT_PAD, w: Math.max(g.box.w - TEXT_PAD * 2, l.fontSize) + (s.props.autoSize ? l.fontSize : 0), h: Math.max(l.height, l.lineHeight) };
        const c = textPaint(s).color;
        return { box, rotBox: g.box, rotation, font: l.fontSize, align: alignOf(s.props.align), color: c === PALETTE.white.solid ? INK : c, vpad: 0, wrap: !s.props.autoSize, st: textStyleOf(s.props, "text") };
      }
      case "frame": {
        const lb = frameLabelBox(s, z);
        const box = { x: lb.x, y: lb.y, w: Math.max(lb.w, 220 / z), h: lb.h };
        return { box, rotBox: box, rotation: 0, font: frameLabelPx(z), align: "left", color: FRAME_LABEL, vpad: 0, wrap: false, st: FRAME_TITLE };
      }
      case "arrow": {
        const m = polylineMid(g.path ?? g.outline);
        const fs = FONT_SIZE[s.props.size];
        const l = layoutText(s.props.text || " ", fs, 240, PLAIN);
        const w = 240;
        const box = { x: m.x - w / 2, y: m.y - l.height / 2, w, h: Math.max(l.height, l.lineHeight) };
        return { box, rotBox: box, rotation: 0, font: fs, align: "center", color: swatch(s.props.color).solid, vpad: 0, wrap: true };
      }
      default: {
        const box = { x: s.x, y: s.y, w: STICKY_SIZE, h: STICKY_SIZE };
        return { box, rotBox: box, rotation: 0, font: 16, align: "left", color: "#000", vpad: 0, wrap: true };
      }
    }
  }

  /** Reposition after camera or shape changes. */
  sync() {
    if (!this.editingId) return;
    const s = this.editor.store.getShape(this.editingId);
    if (!s) {
      this.stop();
      return;
    }
    const a = this.area(s);
    const z = this.editor.camera.z;
    const tl = rotateAround({ x: a.box.x, y: a.box.y }, boxCenter(a.rotBox), a.rotation);
    const sp = this.editor.pageToScreen(tl);
    const st = this.el.style;
    st.transform = `translate(${sp.x}px, ${sp.y}px) rotate(${a.rotation}rad) scale(${z})`;
    st.width = `${Math.max(1, a.box.w)}px`;
    st.height = `${Math.max(1, a.box.h)}px`;
    st.fontSize = `${a.font}px`;
    const ts = a.st ?? PLAIN;
    st.lineHeight = String(ts.lineHeight);
    st.letterSpacing = `${ts.letterSpacing}em`;
    st.fontFamily = ts.family;
    st.fontWeight = String(ts.weight);
    st.fontStyle = ts.italic ? "italic" : "normal";
    st.textDecoration = [ts.underline && "underline", ts.strike && "line-through"].filter(Boolean).join(" ") || "none";
    st.textAlign = a.align;
    st.color = a.color;
    st.paddingTop = `${a.vpad}px`;
    st.whiteSpace = a.wrap ? "pre-wrap" : "pre";
    // Keep the caret's text in sync if a remote edit changed it.
    const f = this.field(s);
    const v = f ? String((s.props as Record<string, unknown>)[f] ?? "") : "";
    if (v !== this.el.value && document.activeElement !== this.el) this.el.value = v;
  }

  destroy() {
    this.el.remove();
  }
}

export type { ShapeOf };
