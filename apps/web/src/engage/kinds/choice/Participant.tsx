/**
 * Participant UI for multiple choice (plan 02, 3.4): native radios or checkboxes in full-width
 * labels. Reports picks with onChange (null until at least one); ActivityHost owns Send.
 */
import { useId, useState } from "react";
import { choiceLimit, readChoicePicks, type ChoiceDef, type ChoiceResponse, type ChoiceResults } from "@open-board/schema/engage/choice";
import type { KindJoinUI, ParticipantProps } from "../types";
import { ChoiceBars } from "./ChoiceBars";
import "./choice.css";

export function choiceHint(def: ChoiceDef): string {
  const k = choiceLimit(def);
  if (k === 1) return "Pick one";
  return k >= def.options.length ? "Pick any that apply" : `Pick up to ${k}`;
}

export function ChoiceParticipant({ def, value, onChange, disabled }: ParticipantProps<ChoiceDef, ChoiceResponse>) {
  const id = useId();
  const k = choiceLimit(def);
  const multi = k > 1;
  const picks = (value?.picks ?? []).filter((i) => i < def.options.length);
  const full = multi && picks.length >= k;
  const [limitMsg, setLimitMsg] = useState(false);

  const toggle = (i: number) => {
    if (disabled) return;
    if (!multi) {
      setLimitMsg(false);
      onChange({ picks: [i] });
      return;
    }
    if (picks.includes(i)) {
      setLimitMsg(false);
      const next = picks.filter((p) => p !== i);
      onChange(next.length ? { picks: next } : null);
      return;
    }
    if (full) {
      setLimitMsg(true);
      return;
    }
    setLimitMsg(false);
    onChange({ picks: [...picks, i] });
  };

  return (
    <fieldset className="ob-choice" aria-describedby={`${id}-hint`}>
      <legend className="ob-choice-legend">{def.title}</legend>
      <p id={`${id}-hint`} className="ob-choice-hint">{choiceHint(def)}</p>
      <div className="ob-choice-list">
        {def.options.map((o, i) => {
          const on = picks.includes(i);
          const blocked = full && !on;
          return (
            <label key={i} className="ob-choice-opt" aria-disabled={blocked || undefined}>
              <input
                type={multi ? "checkbox" : "radio"}
                name={`${id}-pick`}
                checked={on}
                disabled={disabled}
                aria-disabled={blocked || undefined}
                // Controlled: a blocked checkbox stays focusable and unchecked; toggle explains why.
                onChange={() => toggle(i)}
              />
              <span>{o.text}</span>
            </label>
          );
        })}
      </div>
      {multi && (
        <p className="ob-choice-count" aria-live="polite">
          {picks.length} of {k} picked
        </p>
      )}
      <p className="ob-choice-limit" aria-live="polite">
        {limitMsg ? `You can pick up to ${k}. Unpick one first.` : ""}
      </p>
    </fieldset>
  );
}

export function ChoiceParticipantResults({ def, results, mine }: { def: ChoiceDef; results: ChoiceResults; mine?: unknown }) {
  return (
    <ChoiceBars
      options={def.options.map((o) => o.text)}
      counts={results.counts}
      respondents={results.respondents}
      showAs={def.showAs}
      mine={mine == null ? undefined : readChoicePicks(def, mine)}
    />
  );
}

export const choiceJoin: KindJoinUI<ChoiceDef, ChoiceResponse, ChoiceResults> = {
  kind: "choice",
  Participant: ChoiceParticipant,
  ParticipantResults: ChoiceParticipantResults,
};
