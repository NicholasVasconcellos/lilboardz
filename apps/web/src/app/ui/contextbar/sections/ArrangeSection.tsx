/** Arrange popover: align, distribute, tidy up and auto-layout for 2+ selected items. */
import * as cmd from "../../../engine/commands";
import type { Editor } from "../../../engine/editor";
import { keepCanvasFocus } from "../../Toolbar";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarGroup, MenuItem, Popover, usePopover } from "../parts";

const ALIGNS: Array<{ kind: cmd.AlignKind; label: string; key: string }> = [
  { kind: "left", label: "Align left", key: "A" },
  { kind: "center", label: "Align center", key: "H" },
  { kind: "right", label: "Align right", key: "D" },
  { kind: "top", label: "Align top", key: "W" },
  { kind: "middle", label: "Align middle", key: "V" },
  { kind: "bottom", label: "Align bottom", key: "S" },
];

export function ArrangeSection({ editor }: SectionProps) {
  return (
    <BarGroup label="Arrange">
      <Popover id="arrange" label="Arrange" button={<CbIcon name="arrange" />} width={232}>
        <ArrangeMenu editor={editor} />
      </Popover>
    </BarGroup>
  );
}

/** Rendered only while the popover is open, so arrangeInfo runs on demand. */
export function ArrangeMenu({ editor }: { editor: Editor }) {
  const pop = usePopover("arrange");
  const run = (fn: () => void) => () => {
    fn();
    pop.close();
  };
  const info = cmd.arrangeInfo(editor);
  const alt = (k: string) => cmd.shortcutLabel(["alt", k]);
  const altShift = (k: string) => cmd.shortcutLabel(["alt", "shift", k]);
  return (
    <div role="menu" aria-label="Arrange">
      <div className="ob-cb-arrange-grid">
        {ALIGNS.map((a) => (
          <button
            key={a.kind}
            type="button"
            role="menuitem"
            className="ob-cb-arrange-btn"
            aria-label={a.label}
            title={`${a.label} · ${alt(a.key)}`}
            disabled={info.units < 2}
            onMouseDown={keepCanvasFocus}
            onClick={run(() => cmd.align(editor, a.kind))}
          >
            <CbIcon name={`al-${a.kind}`} />
          </button>
        ))}
      </div>
      <hr className="ob-cb-hr" />
      <MenuItem label="Distribute horizontally" icon={<CbIcon name="dist-h" size={18} />} shortcut={altShift("H")}
        disabled={info.units < 3} onClick={run(() => cmd.distribute(editor, "x"))} />
      <MenuItem label="Distribute vertically" icon={<CbIcon name="dist-v" size={18} />} shortcut={altShift("V")}
        disabled={info.units < 3} onClick={run(() => cmd.distribute(editor, "y"))} />
      <hr className="ob-cb-hr" />
      <MenuItem label="Tidy up" icon={<CbIcon name="tidy" size={18} />} shortcut={altShift("T")}
        disabled={info.units < 2} onClick={run(() => cmd.tidy(editor))} />
      <MenuItem label="Auto-layout right" icon={<CbIcon name="flow-right" size={18} />} shortcut={altShift("L")}
        disabled={!info.canLayout} onClick={run(() => cmd.autoLayout(editor, "right"))} />
      <MenuItem label="Auto-layout down" icon={<CbIcon name="flow-down" size={18} />} shortcut={altShift("K")}
        disabled={!info.canLayout} onClick={run(() => cmd.autoLayout(editor, "down"))} />
    </div>
  );
}
