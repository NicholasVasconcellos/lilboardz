/** Connect the selected shapes with arrows (L), and group / ungroup them. */
import * as cmd from "../../../engine/commands";
import { kbd } from "../../../engine/keymap";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarButton, BarGroup } from "../parts";

export function ConnectSection({ editor }: SectionProps) {
  const connect = cmd.canConnect(editor);
  const nodes = connect ? cmd.connectNodes(editor).length : 0;
  const single = cmd.isSingleGroup(editor);
  const groupable = editor.selection.size >= 2;
  if (!connect && !groupable) return null;
  return (
    <BarGroup label="Connect and group">
      {connect && (
        <BarButton label={`${nodes > 2 ? "Connect in order" : "Connect"} · ${kbd("arrange.connect")}`} onClick={() => void cmd.connectShapes(editor)}>
          <CbIcon name="connect" />
        </BarButton>
      )}
      {groupable && (single
        ? (
          <BarButton label={`Ungroup · ${kbd("arrange.ungroup")}`} onClick={() => cmd.ungroup(editor)}>
            <CbIcon name="ungroup" />
          </BarButton>
        )
        : (
          <BarButton label={`Group · ${kbd("arrange.group")}`} onClick={() => cmd.group(editor)}>
            <CbIcon name="group" />
          </BarButton>
        ))}
    </BarGroup>
  );
}
