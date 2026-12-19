/** Open-ended settings in the activity editor (plan 03, 3.2). Common fields come from the shell. */
import { MAX_OPEN_PER_PERSON, OpenDef } from "@open-board/schema/engage";
import { ColorGrid } from "../../../app/ui/contextbar/parts";
import type { KindEditorUI } from "../types";
import { OpenReview } from "./Review";

function Segmented<T extends string>({ label, value, options, onPick }: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onPick(v: T): void;
}) {
  return (
    <div className="ob-col">
      <span className="ob-pop-label" id={`ob-open-${label}`}>{label}</span>
      <div className="ob-row ob-open-seg" role="group" aria-labelledby={`ob-open-${label}`}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className="ob-pill ob-pill-sm"
            aria-pressed={value === o.value}
            disabled={o.disabled}
            onClick={() => onPick(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function OpenEditor({ def: raw, onChange }: { def: OpenDef; onChange(def: OpenDef): void }) {
  // Fill defaults for older or hand-written defs.
  const parsed = OpenDef.safeParse(raw);
  const def = parsed.success ? parsed.data : raw;
  const set = (patch: Partial<OpenDef>) => onChange({ ...def, ...patch });
  const per = def.maxPerPerson ?? 3;
  return (
    <>
      <span className="ob-pop-label" id="ob-open-per">Answers per person</span>
      <div className="ob-row" role="group" aria-labelledby="ob-open-per">
        <button type="button" className="ob-pill ob-pill-sm" aria-label="Fewer answers per person" disabled={per <= 1} onClick={() => set({ maxPerPerson: per - 1 })}>−</button>
        <output className="ob-open-per" aria-live="polite">{per}</output>
        <button type="button" className="ob-pill ob-pill-sm" aria-label="More answers per person" disabled={per >= MAX_OPEN_PER_PERSON} onClick={() => set({ maxPerPerson: per + 1 })}>+</button>
      </div>
      <label className="ob-check">
        <input type="checkbox" checked={!!def.likes} onChange={(e) => set({ likes: e.target.checked })} /> Likes on answers
      </label>
      <Segmented
        label="Layout"
        value={def.layout ?? "grid"}
        options={[{ value: "grid", label: "Grid" }, { value: "flow", label: "Flowing" }]}
        onPick={(layout) => set({ layout })}
      />
      <Segmented
        label="Sort"
        value={def.likes && def.sort === "top" ? "top" : "newest"}
        options={[{ value: "newest", label: "Newest" }, { value: "top", label: "Most liked", disabled: !def.likes }]}
        onPick={(sort) => set({ sort })}
      />
      <span className="ob-pop-label">Card color</span>
      <ColorGrid kind="note" value={def.color ?? "yellow"} onPick={(c) => c && !c.startsWith("#") && set({ color: c as NonNullable<OpenDef["color"]> })} />
    </>
  );
}

export const openEditor: KindEditorUI<OpenDef> = {
  kind: "open",
  icon: <span aria-hidden="true">✎</span>,
  description: "People type short answers. Shown as a wall of cards.",
  Editor: OpenEditor,
  Review: OpenReview,
  reviewLabel: "Review answers",
};
