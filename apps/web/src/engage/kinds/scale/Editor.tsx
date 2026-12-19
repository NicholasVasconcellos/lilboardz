/**
 * Scales editor form (plan 05, 3.1): statements, label preset, steps, style, end labels.
 * Emits only valid defs: an emptied statement keeps its old text until blur, then the row is
 * dropped (the last row stays, as a single rating). While the activity has answers, structural
 * controls (steps, style, add, remove, reorder) are disabled; text edits still apply.
 */
import { useEffect, useId, useRef, useState } from "react";
import { cleanText } from "@open-board/schema/collab";
import {
  MAX_SCALE_FACE_STEPS, MAX_SCALE_LABEL, MAX_SCALE_STATEMENTS, MAX_SCALE_STATEMENT_TEXT, MAX_SCALE_STEPS, MIN_SCALE_STEPS,
  SCALE_PRESET_IDS, SCALE_PRESET_NAMES, SCALE_STYLES, ScaleDef, applyPreset, newStatementId, presetOf, scaleCardHeight,
  type ScaleStyle,
} from "@open-board/schema/engage";
import { Icon } from "../../../app/ui/icons";
import type { KindEditorUI, KindEditorProps } from "../types";

const STYLE_NAMES: Record<ScaleStyle, string> = { numbers: "Numbers", stars: "Stars", faces: "Faces" };
export const SCALE_EDITOR_COPY = {
  locked: "This activity has answers. Stop and reset it to change the scale.",
  maxStatements: `Up to ${MAX_SCALE_STATEMENTS} statements`,
  facesMax: `Faces go up to ${MAX_SCALE_FACE_STEPS}`,
} as const;

/** A text input that writes cleaned text as you type and shows the raw text while focused. */
function TextField(props: {
  id?: string;
  label?: string;
  value: string;
  max: number;
  placeholder?: string;
  /** Cleaned text; "" only when `allowEmpty`. */
  onText(text: string): void;
  allowEmpty: boolean;
  /** Blur with empty text (when empty is not allowed). */
  onEmptyBlur?(): void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      id={props.id}
      className={props.className ?? "ob-input ob-input-sm"}
      aria-label={props.label}
      maxLength={props.max * 2}
      placeholder={props.placeholder}
      value={draft ?? props.value}
      onFocus={() => setDraft(props.value)}
      onBlur={() => {
        if (draft !== null && !cleanText(draft, props.max) && !props.allowEmpty) props.onEmptyBlur?.();
        setDraft(null);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        const c = cleanText(e.target.value, props.max);
        if ((c || props.allowEmpty) && c !== props.value) props.onText(c);
      }}
    />
  );
}

export function ScaleEditor({ def, onChange, locked = false }: KindEditorProps<ScaleDef>) {
  const uid = useId();
  const list = useRef<HTMLOListElement>(null);
  // After a row is removed, keep keyboard focus in the list (on the row now at that place).
  const [focusRow, setFocusRow] = useState<number | null>(null);
  useEffect(() => {
    if (focusRow === null) return;
    list.current?.querySelectorAll<HTMLInputElement>("input")[focusRow]?.focus();
    setFocusRow(null);
  }, [focusRow]);
  const emit = (next: ScaleDef) => {
    // Never write an invalid def (the card would show "Update needed").
    if (ScaleDef.safeParse(next).success) onChange(next);
  };
  const S = def.statements.length;
  const preset = presetOf(def);
  const setStatements = (statements: ScaleDef["statements"]) => emit({ ...def, statements });
  const move = (i: number, d: -1 | 1) => {
    const list = [...def.statements];
    const [s] = list.splice(i, 1);
    list.splice(i + d, 0, s!);
    setStatements(list);
  };
  const remove = (i: number) => {
    // A sole statement may be empty (single rating), but one left with text stays as it is.
    setStatements(def.statements.filter((_, j) => j !== i));
  };
  const setSteps = (steps: number) => {
    const max = def.style === "faces" ? MAX_SCALE_FACE_STEPS : MAX_SCALE_STEPS;
    emit({ ...def, steps: Math.max(MIN_SCALE_STEPS, Math.min(max, steps)) });
  };

  return (
    <div className="ob-col ob-scale-editor">
      <span className="ob-pop-label" id={`${uid}-st`}>Statements</span>
      <ol ref={list} className="ob-poll-edit" aria-labelledby={`${uid}-st`}>
        {def.statements.map((s, i) => (
          <li key={s.id} className="ob-row">
            <TextField
              label={`Statement ${i + 1}`}
              value={s.text}
              max={MAX_SCALE_STATEMENT_TEXT}
              placeholder={S === 1 ? "Optional: leave empty to rate the question" : `Statement ${i + 1}`}
              allowEmpty={S === 1}
              onText={(text) => setStatements(def.statements.map((x) => (x.id === s.id ? { ...x, text } : x)))}
              onEmptyBlur={() => {
                if (!locked && S > 1) remove(i);
              }}
            />
            <button type="button" className="ob-btn ob-btn-sm" aria-label={`Move statement ${i + 1} up`} disabled={locked || i === 0} onClick={() => move(i, -1)}>
              <span aria-hidden="true">↑</span>
            </button>
            <button type="button" className="ob-btn ob-btn-sm" aria-label={`Move statement ${i + 1} down`} disabled={locked || i === S - 1} onClick={() => move(i, 1)}>
              <span aria-hidden="true">↓</span>
            </button>
            <button type="button" className="ob-btn ob-btn-sm" aria-label={`Remove statement ${i + 1}`} disabled={locked || S === 1} onClick={() => {
              remove(i);
              setFocusRow(Math.min(i, S - 2));
            }}>
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="ob-pill ob-pill-sm ob-poll-add"
        disabled={locked || S >= MAX_SCALE_STATEMENTS}
        onClick={() => {
          // A single rating (empty text) becomes a normal statement list.
          const list = def.statements.map((x, j) => (x.text ? x : { ...x, text: `Statement ${j + 1}` }));
          setStatements([...list, { id: newStatementId(), text: `Statement ${S + 1}` }]);
        }}
      >
        <Icon name="plus" size={16} /> Add statement
      </button>
      {S >= MAX_SCALE_STATEMENTS && <p className="ob-pop-help">{SCALE_EDITOR_COPY.maxStatements}</p>}

      <label className="ob-pop-label" htmlFor={`${uid}-preset`}>Labels</label>
      <select
        id={`${uid}-preset`}
        className="ob-input ob-input-sm"
        value={preset}
        disabled={locked}
        onChange={(e) => {
          const v = e.target.value;
          if ((SCALE_PRESET_IDS as string[]).includes(v)) emit(applyPreset(def, v as (typeof SCALE_PRESET_IDS)[number]));
        }}
      >
        {SCALE_PRESET_IDS.map((id) => (
          <option key={id} value={id}>{SCALE_PRESET_NAMES[id]}</option>
        ))}
        <option value="custom" disabled>Custom</option>
      </select>

      <span className="ob-pop-label" id={`${uid}-steps`}>Steps</span>
      <div className="ob-row" role="group" aria-labelledby={`${uid}-steps`}>
        <button type="button" className="ob-btn ob-btn-sm" aria-label="Fewer steps" disabled={locked || def.steps <= MIN_SCALE_STEPS} onClick={() => setSteps(def.steps - 1)}>−</button>
        <output className="ob-scale-steps-n" aria-live="polite">{def.steps}</output>
        <button
          type="button"
          className="ob-btn ob-btn-sm"
          aria-label="More steps"
          disabled={locked || def.steps >= (def.style === "faces" ? MAX_SCALE_FACE_STEPS : MAX_SCALE_STEPS)}
          onClick={() => setSteps(def.steps + 1)}
        >
          +
        </button>
      </div>
      {def.style === "faces" && <p className="ob-pop-help">{SCALE_EDITOR_COPY.facesMax}</p>}

      <span className="ob-pop-label" id={`${uid}-style`}>Style</span>
      <div className="ob-row" role="group" aria-labelledby={`${uid}-style`}>
        {SCALE_STYLES.map((st) => (
          <button
            key={st}
            type="button"
            className="ob-pill ob-pill-sm"
            aria-pressed={def.style === st}
            disabled={locked}
            onClick={() => emit({ ...def, style: st, steps: st === "faces" ? Math.min(def.steps, MAX_SCALE_FACE_STEPS) : def.steps })}
          >
            {STYLE_NAMES[st]}
          </button>
        ))}
      </div>

      <label className="ob-pop-label" htmlFor={`${uid}-min`}>Low label</label>
      <TextField id={`${uid}-min`} value={def.minLabel} max={MAX_SCALE_LABEL} allowEmpty onText={(minLabel) => emit({ ...def, minLabel })} className="ob-input" />
      <label className="ob-pop-label" htmlFor={`${uid}-max`}>High label</label>
      <TextField id={`${uid}-max`} value={def.maxLabel} max={MAX_SCALE_LABEL} allowEmpty onText={(maxLabel) => emit({ ...def, maxLabel })} className="ob-input" />

      {locked && <p className="ob-pop-help" role="note">{SCALE_EDITOR_COPY.locked}</p>}
    </div>
  );
}

function ScaleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M4 18h16M6 18v-4M10 18v-7M14 18v-10M18 18v-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export const scaleEditor: KindEditorUI<ScaleDef> = {
  kind: "scale",
  icon: <ScaleIcon />,
  description: "Rate statements on a scale of 2 to 10 (numbers, stars or faces).",
  Editor: ScaleEditor,
  minHeight: (def) => scaleCardHeight(Array.isArray(def.statements) ? def.statements.length : 0),
};
