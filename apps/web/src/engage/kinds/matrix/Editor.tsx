/**
 * Facilitator form for a 2x2 matrix (plan 07, 3.1): preset, axes, quadrant labels, items,
 * spread and skip settings. Text fields keep what the user typed locally and write the
 * cleaned def whenever it is valid (empty item rows are dropped from the saved def).
 */
import { useEffect, useRef, useState } from "react";
import { COLORS } from "@open-board/schema";

type ColorName = (typeof COLORS)[number];
import {
  MATRIX_ITEM_COLORS, MATRIX_MAX_AXIS_END, MATRIX_MAX_AXIS_NAME, MATRIX_MAX_ITEMS, MATRIX_MAX_ITEM_TEXT, MATRIX_MAX_QUADRANT,
  MATRIX_PRESETS, MATRIX_PRESET_LABELS, MatrixDef, matchesPreset, matrixPreset, newItemId,
  type MatrixPresetId,
} from "@open-board/schema/engage";
import { cleanText } from "@open-board/schema/collab";
import type { KindEditorUI } from "../types";

interface Form {
  preset: MatrixPresetId;
  x: { name: string; low: string; high: string };
  y: { name: string; low: string; high: string };
  quadrants: { tl: string; tr: string; bl: string; br: string };
  items: Array<{ id: string; text: string; color: ColorName }>;
  showSpread: boolean;
  requireAll: boolean;
}

const formOf = (d: MatrixDef): Form => ({
  preset: d.preset,
  x: { ...d.x },
  y: { ...d.y },
  quadrants: { ...d.quadrants },
  items: d.items.map((i) => ({ ...i })),
  showSpread: d.showSpread,
  requireAll: d.requireAll,
});

/** The def a form makes, or an error message. */
export function defFromForm(base: MatrixDef, f: Form): { def: MatrixDef } | { error: string } {
  const items = f.items
    .map((i) => ({ ...i, text: cleanText(i.text, MATRIX_MAX_ITEM_TEXT) }))
    .filter((i) => i.text);
  if (items.length === 0) return { error: "Add at least one item" };
  const axis = (a: Form["x"]) => ({ name: cleanText(a.name, MATRIX_MAX_AXIS_NAME), low: cleanText(a.low, MATRIX_MAX_AXIS_END), high: cleanText(a.high, MATRIX_MAX_AXIS_END) });
  const x = axis(f.x);
  const y = axis(f.y);
  if (!x.name || !y.name) return { error: "Name both axes" };
  const q = (v: string) => cleanText(v, MATRIX_MAX_QUADRANT);
  const quadrants = { tl: q(f.quadrants.tl), tr: q(f.quadrants.tr), bl: q(f.quadrants.bl), br: q(f.quadrants.br) };
  const draft = { preset: f.preset, x, y, quadrants };
  const r = MatrixDef.safeParse({
    ...base, ...draft, preset: matchesPreset(draft) ? f.preset : "custom",
    items: items.slice(0, MATRIX_MAX_ITEMS), showSpread: f.showSpread, requireAll: f.requireAll,
  });
  return r.success ? { def: r.data } : { error: "Check the fields" };
}

/** The def fields this form owns (the shell owns title and the common switches). */
const owned = (d: MatrixDef) => JSON.stringify([d.preset, d.x, d.y, d.quadrants, d.items, d.showSpread, d.requireAll]);

/** The preset whose labels a form shows exactly: its own preset first, else any other; else custom. */
function presetOf(f: Pick<Form, "preset" | "x" | "y" | "quadrants">): MatrixPresetId {
  if (matchesPreset(f)) return f.preset;
  return MATRIX_PRESETS.find((p) => p !== "custom" && matchesPreset({ ...f, preset: p })) ?? "custom";
}

const COLOR_LABEL = (c: string) => c.replace("-", " ");

export function MatrixEditor({ def, onChange }: { def: MatrixDef; onChange(def: MatrixDef): void }) {
  const [form, setForm] = useState<Form>(() => formOf(def));
  const [ask, setAsk] = useState<MatrixPresetId | null>(null);
  const written = useRef(owned(def));
  // Axes as last set outside this form (open, undo, another person): answers given before used them.
  const baseAxes = useRef(JSON.stringify([def.x, def.y, def.quadrants]));
  // A def changed elsewhere (undo, another person) replaces the form. Changes to fields the form
  // doesn't own (the shell's Question and switches) keep it, with any empty rows just added.
  useEffect(() => {
    const s = owned(def);
    if (s !== written.current) {
      written.current = s;
      baseAxes.current = JSON.stringify([def.x, def.y, def.quadrants]);
      setForm(formOf(def));
    }
  }, [def]);

  const result = defFromForm(def, form);
  const update = (f: Form) => {
    setForm(f);
    const r = defFromForm(def, f);
    if ("def" in r) {
      const s = owned(r.def);
      if (s !== written.current) {
        written.current = s;
        onChange(r.def);
      }
    }
  };
  const edit = (patch: Partial<Form>) => update({ ...form, ...patch });
  // Editing any axis or quadrant text marks the form custom (the texts stay), unless the
  // labels are a preset's again (typed back).
  const editLabels = (patch: Partial<Form>) => {
    setAsk(null); // a pending "replace?" would overwrite this edit
    const next = { ...form, ...patch };
    update({ ...next, preset: presetOf(next) });
  };
  // Axes as first shown: answers given before a change used them.
  const axesChanged = JSON.stringify([form.x, form.y, form.quadrants]) !== baseAxes.current;
  const applyPreset = (p: MatrixPresetId) => {
    setAsk(null);
    update({ ...form, preset: p, ...matrixPreset(p) });
  };
  const choosePreset = (p: MatrixPresetId) => {
    // Confirm before overwriting labels the user typed.
    if (matchesPreset(form)) applyPreset(p);
    else setAsk(p);
  };
  const setItem = (i: number, patch: Partial<Form["items"][number]>) => edit({ items: form.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= form.items.length) return;
    const items = [...form.items];
    [items[i], items[j]] = [items[j]!, items[i]!];
    edit({ items });
  };
  const full = form.items.length >= MATRIX_MAX_ITEMS;

  const axisFields = (k: "x" | "y", label: string) => (
    <fieldset className="ob-mx-ed-axis">
      <legend className="ob-pop-label">{label}</legend>
      <input className="ob-input" aria-label={`${label} name`} maxLength={MATRIX_MAX_AXIS_NAME} value={form[k].name} onChange={(e) => editLabels({ [k]: { ...form[k], name: e.target.value } })} />
      <div className="ob-row ob-mx-ed-ends">
        <input className="ob-input" aria-label={`${label} low end`} placeholder="Low end" maxLength={MATRIX_MAX_AXIS_END} value={form[k].low} onChange={(e) => editLabels({ [k]: { ...form[k], low: e.target.value } })} />
        <input className="ob-input" aria-label={`${label} high end`} placeholder="High end" maxLength={MATRIX_MAX_AXIS_END} value={form[k].high} onChange={(e) => editLabels({ [k]: { ...form[k], high: e.target.value } })} />
      </div>
    </fieldset>
  );
  const quad = (k: keyof Form["quadrants"], label: string) => (
    <input className="ob-input" aria-label={`${label} quadrant label`} placeholder={label} maxLength={MATRIX_MAX_QUADRANT} value={form.quadrants[k]} onChange={(e) => editLabels({ quadrants: { ...form.quadrants, [k]: e.target.value } })} />
  );

  return (
    <div className="ob-col ob-mx-ed">
      <label className="ob-pop-label" htmlFor="ob-mx-preset">Axes</label>
      <select id="ob-mx-preset" className="ob-input" value={form.preset} onChange={(e) => choosePreset(e.target.value as MatrixPresetId)}>
        {MATRIX_PRESETS.map((p) => (
          <option key={p} value={p}>{MATRIX_PRESET_LABELS[p]}</option>
        ))}
      </select>
      {ask && (
        <div className="ob-engage-warn" role="alertdialog" aria-label="Replace labels">
          <p>Replace your axis and quadrant labels?</p>
          <div className="ob-row">
            <button type="button" className="ob-pill ob-pill-primary" onClick={() => applyPreset(ask)}>Replace</button>
            <button type="button" className="ob-pill" onClick={() => setAsk(null)}>Keep mine</button>
          </div>
        </div>
      )}
      {axisFields("x", "X axis")}
      {axisFields("y", "Y axis")}
      <fieldset className="ob-mx-ed-quads">
        <legend className="ob-pop-label">Quadrant labels</legend>
        <div className="ob-mx-ed-grid">
          {quad("tl", "Top left")}
          {quad("tr", "Top right")}
          {quad("bl", "Bottom left")}
          {quad("br", "Bottom right")}
        </div>
      </fieldset>
      {axesChanged && (
        <p className="ob-engage-warn" role="note">If people already answered, they used the old axes. Reset to clear their answers.</p>
      )}
      <fieldset>
        <legend className="ob-pop-label">Items</legend>
        <ol className="ob-mx-ed-items">
          {form.items.map((it, i) => (
            <li key={it.id} className="ob-row">
              <select
                className="ob-input ob-mx-ed-color"
                aria-label={`Color of item ${i + 1}`}
                value={it.color}
                onChange={(e) => setItem(i, { color: e.target.value as ColorName })}
              >
                {COLORS.map((c) => <option key={c} value={c}>{COLOR_LABEL(c)}</option>)}
              </select>
              <input className="ob-input" aria-label={`Item ${i + 1}`} maxLength={MATRIX_MAX_ITEM_TEXT} value={it.text} onChange={(e) => setItem(i, { text: e.target.value })} />
              <button type="button" className="ob-pill" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="ob-pill" aria-label={`Move item ${i + 1} down`} disabled={i === form.items.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="ob-pill" aria-label={`Remove item ${i + 1}`} onClick={() => edit({ items: form.items.filter((_, j) => j !== i) })}>×</button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="ob-pill"
          disabled={full}
          onClick={() => edit({ items: [...form.items, { id: newItemId(), text: "", color: MATRIX_ITEM_COLORS[form.items.length % MATRIX_ITEM_COLORS.length]! }] })}
        >
          + Add item
        </button>
        {full && <p className="ob-pop-help">10 items is the limit</p>}
      </fieldset>
      {"error" in result && <p className="ob-engage-error" role="alert">{result.error}</p>}
      <label className="ob-check">
        <input type="checkbox" checked={form.showSpread} onChange={(e) => edit({ showSpread: e.target.checked })} /> Show individual answers
      </label>
      <p className="ob-pop-help">Hover an item to see where each person placed it (up to 50). With few people, answers may be easy to attribute.</p>
      <label className="ob-check">
        <input type="checkbox" checked={form.requireAll} onChange={(e) => edit({ requireAll: e.target.checked })} /> Everyone must place every item
      </label>
      <p className="ob-pop-help">When off, people can skip items.</p>
    </div>
  );
}

export const matrixEditor: KindEditorUI<MatrixDef> = {
  kind: "matrix",
  icon: (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <rect x="2.5" y="2.5" width="15" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 2.5v15M2.5 10h15" stroke="currentColor" strokeWidth="1" strokeDasharray="2 1.5" />
      <circle cx="13.5" cy="6.5" r="2" fill="currentColor" />
    </svg>
  ),
  description: "Place items on two axes, like effort and impact.",
  Editor: MatrixEditor,
};
