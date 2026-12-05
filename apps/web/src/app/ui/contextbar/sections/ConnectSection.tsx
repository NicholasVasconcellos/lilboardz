/** Connect the selected shapes with arrows (L), and group / ungroup them. */
import * as cmd from "../../../engine/commands";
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
        <BarButton label={nodes > 2 ? "Connect in order · L" : "Connect · L"} onClick={() => void cmd.connectShapes(editor)}>
          <CbIcon name="connect" />
        </BarButton>
      )}
      {groupable && (single
        ? (
          <BarButton label={`Ungroup · ${cmd.shortcutLabel(["mod", "shift", "G"])}`} onClick={() => cmd.ungroup(editor)}>
            <CbIcon name="ungroup" />
          </BarButton>
        )
        : (
          <BarButton label={`Group · ${cmd.shortcutLabel(["mod", "G"])}`} onClick={() => cmd.group(editor)}>
            <CbIcon name="group" />
          </BarButton>
        ))}
    </BarGroup>
  );
}
