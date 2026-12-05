/** Color for pack icons drawn with currentColor (multi-color icons keep their own colors). */
import { PALETTE, type ColorName } from "../../../engine/theme";
import type { SectionProps } from "../ContextBar";
import { BarGroup, ColorDot, ColorGrid, Popover, PopLabel } from "../parts";

export function IconSection({ editor, sel }: SectionProps) {
  const color = sel.color as ColorName | null;
  return (
    <BarGroup label="Icon">
      <Popover id="icon-color" label="Icon color" button={<ColorDot color={color ? PALETTE[color].solid : null} />}>
        <PopLabel>Icon color</PopLabel>
        <ColorGrid value={color} onPick={(c) => c && editor.setProps({ color: c }, ["icon"])} />
      </Popover>
    </BarGroup>
  );
}
