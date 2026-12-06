/** Arrow controls: heads, reverse, line type, color, style and thickness. */
import type { Arrowhead, ArrowKind } from "../../../engine/editor";
import { PALETTE, swatch, type SizeName } from "../../../engine/theme";
import type { SectionProps } from "../ContextBar";
import { Icon } from "../../icons";
import { kbd } from "../../../engine/keymap";
import { CbIcon } from "../icons";
import { BarButton, BarGroup, ColorDot, ColorGrid, Popover, PopLabel, usePopover } from "../parts";

export const HEADS: Array<{ id: Arrowhead; label: string }> = [
  { id: "none", label: "None" },
  { id: "arrow", label: "Arrow" },
  { id: "dot", label: "Dot" },
];
export const TYPES: Array<{ id: ArrowKind; label: string }> = [
  { id: "straight", label: "Straight" },
  { id: "elbow", label: "Elbow" },
  { id: "curved", label: "Curved" },
];
export const DASHES = [
  { id: "solid", label: "Solid" },
  { id: "dashed", label: "Dashed" },
  { id: "dotted", label: "Dotted" },
  { id: "dashdot", label: "Dash-dot" },
] as const;
export const SIZES: Array<{ id: SizeName; label: string }> = [
  { id: "s", label: "Thin" },
  { id: "m", label: "Medium" },
  { id: "l", label: "Thick" },
  { id: "xl", label: "Extra thick" },
];

/** Line with a head at the right end (mirrored for the start). */
export function HeadIcon({ head, atStart, size = 26 }: { head: Arrowhead | null; atStart: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true" style={atStart ? { transform: "scaleX(-1)" } : undefined}>
      <line x1="3" y1="11" x2={head === "arrow" || head === "dot" ? 16 : 19} y2="11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      {head === "arrow" && <path d="M13 6.5L19.5 11 13 15.5z" fill="currentColor" />}
      {head === "dot" && <circle cx="17" cy="11" r="3" fill="currentColor" />}
    </svg>
  );
}

function HeadPicker({ editor, end, value }: SectionProps & { end: "start" | "end"; value: Arrowhead | null }) {
  const id = `head-${end}`;
  const pop = usePopover(id);
  const name = end === "start" ? "Start" : "End";
  const key = end === "start" ? "arrowheadStart" : "arrowheadEnd";
  return (
    <Popover
      id={id}
      label={`${name} arrowhead${value ? `: ${HEADS.find((h) => h.id === value)!.label}` : ""}`}
      button={value === "none" ? <span className="ob-cb-btn-text">None</span> : <HeadIcon head={value} atStart={end === "start"} />}
      width={150}
    >
      <PopLabel>{name}</PopLabel>
      <div className="ob-cb-seg" role="group" aria-label={`${name} arrowhead`}>
        {HEADS.map((h) => (
          <button key={h.id} type="button" aria-pressed={value === h.id} aria-label={h.label} title={h.label}
            onClick={() => { editor.setStyle(key, h.id); pop.close(); }}>
            <HeadIcon head={h.id} atStart={end === "start"} size={22} />
          </button>
        ))}
      </div>
    </Popover>
  );
}

export function ArrowSection(props: SectionProps) {
  const { editor, sel } = props;
  const color = sel.color ? swatch(sel.color).solid : null;
  const typePop = usePopover("arrow-type");
  // "+" on a loose end, as a button: one unlocked arrow with an end not attached to a shape.
  const only = editor.selection.size === 1 ? [...editor.selection][0]! : null;
  const free = only ? editor.arrowFreeEnd(only) : null;
  const addLabel = `Add shape at ${free === "start" ? "start" : "end"}`;
  const key = kbd("build.arrowAddShape");
  return (
    <>
      {only && free && (
        <BarGroup label="Add">
          <BarButton tour="arrow-add" label={key ? `${addLabel} (${key})` : addLabel} onClick={() => editor.arrowAddShape(only, free)}>
            <Icon name="plus" size={20} />
          </BarButton>
        </BarGroup>
      )}
      <BarGroup label="Arrowheads">
        <HeadPicker {...props} end="start" value={sel.arrowheadStart} />
        <BarButton label="Reverse direction" onClick={() => editor.reverseArrows()}>
          <Icon name="reverse" size={20} />
        </BarButton>
        <HeadPicker {...props} end="end" value={sel.arrowheadEnd} />
      </BarGroup>
      <BarGroup label="Line">
        <Popover
          id="arrow-type"
          label={`Line type${sel.kind ? `: ${TYPES.find((t) => t.id === sel.kind)!.label}` : ""}`}
          button={<><Icon name={`line-${sel.kind ?? "straight"}`} size={20} /><CbIcon name="chevron" size={14} /></>}
          width={170}
        >
          <PopLabel>Line type</PopLabel>
          <div className="ob-cb-seg" role="group" aria-label="Line type">
            {TYPES.map((t) => (
              <button key={t.id} type="button" aria-pressed={sel.kind === t.id} aria-label={t.label} title={t.label}
                onClick={() => { editor.setStyle("kind", t.id); typePop.close(); }}>
                <Icon name={`line-${t.id}`} size={20} />
              </button>
            ))}
          </div>
        </Popover>
        <Popover id="arrow-color" label="Line color and style" button={<ColorDot color={color} />} width={300}>
          <PopLabel>Color</PopLabel>
          <ColorGrid value={sel.color} onPick={(c) => c && editor.setStyle("color", c)} />
          <PopLabel>Style</PopLabel>
          <div className="ob-cb-seg" role="group" aria-label="Line style">
            {DASHES.map((d) => (
              <button key={d.id} type="button" aria-pressed={sel.dash === d.id} aria-label={d.label} title={d.label} onClick={() => editor.setStyle("dash", d.id)}>
                <svg width="40" height="12" viewBox="0 0 40 12" aria-hidden="true">
                  <line x1="3" y1="6" x2="37" y2="6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
                    strokeDasharray={d.id === "dashed" ? "6 5" : d.id === "dotted" ? "0.1 5" : d.id === "dashdot" ? "6 3.5 0.1 3.5" : undefined} />
                </svg>
              </button>
            ))}
          </div>
          <PopLabel>Thickness</PopLabel>
          <div className="ob-cb-seg" role="group" aria-label="Line thickness">
            {SIZES.map((s, i) => (
              <button key={s.id} type="button" aria-pressed={sel.size === s.id} aria-label={s.label} title={s.label} onClick={() => editor.setStyle("size", s.id)}>
                <span className="ob-cb-thick" style={{ height: 1.5 + i * 1.5 }} />
              </button>
            ))}
          </div>
        </Popover>
      </BarGroup>
    </>
  );
}
