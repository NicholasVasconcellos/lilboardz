/** Arrange popover: align, distribute, tidy up and auto-layout for 2+ selected items. */
import * as cmd from "../../../engine/commands";
import { useKeymapVersion } from "../../useEditor";
import type { Editor } from "../../../engine/editor";
import { kbd, withKey } from "../../../engine/keymap";
import { keepCanvasFocus } from "../../canvasFocus";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarGroup, MenuItem, Popover, usePopover } from "../parts";

const ALIGNS: Array<{ kind: cmd.AlignKind; label: string }> = [
  { kind: "left", label: "Align left" },
  { kind: "center", label: "Align center" },
  { kind: "right", label: "Align right" },
  { kind: "top", label: "Align top" },
  { kind: "middle", label: "Align middle" },
  { kind: "bottom", label: "Align bottom" },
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
  useKeymapVersion(); // labels follow custom shortcuts
  const pop = usePopover("arrange");
  const run = (fn: () => void) => () => {
    fn();
    pop.close();
  };
  const info = cmd.arrangeInfo(editor);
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
            title={withKey(a.label, `arrange.align.${a.kind}`)}
            disabled={info.units < 2}
            onMouseDown={keepCanvasFocus}
            onClick={run(() => cmd.align(editor, a.kind))}
          >
            <CbIcon name={`al-${a.kind}`} />
          </button>
        ))}
      </div>
      <hr className="ob-cb-hr" />
      <MenuItem label="Distribute horizontally" icon={<CbIcon name="dist-h" size={18} />} shortcut={kbd("arrange.distribute.h")}
        disabled={info.units < 3} onClick={run(() => cmd.distribute(editor, "x"))} />
      <MenuItem label="Distribute vertically" icon={<CbIcon name="dist-v" size={18} />} shortcut={kbd("arrange.distribute.v")}
        disabled={info.units < 3} onClick={run(() => cmd.distribute(editor, "y"))} />
      <hr className="ob-cb-hr" />
      <MenuItem label="Tidy up" icon={<CbIcon name="tidy" size={18} />} shortcut={kbd("arrange.tidy")}
        disabled={info.units < 2} onClick={run(() => cmd.tidy(editor))} />
      <MenuItem label="Auto-layout right" icon={<CbIcon name="flow-right" size={18} />} shortcut={kbd("arrange.layout.right")}
        disabled={!info.canLayout} onClick={run(() => cmd.autoLayout(editor, "right"))} />
      <MenuItem label="Auto-layout down" icon={<CbIcon name="flow-down" size={18} />} shortcut={kbd("arrange.layout.down")}
        disabled={!info.canLayout} onClick={run(() => cmd.autoLayout(editor, "down"))} />
    </div>
  );
}
