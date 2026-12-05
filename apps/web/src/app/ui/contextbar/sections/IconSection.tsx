/**
 * Icon (pack shape) controls: icon color for icons drawn with currentColor
 * (multi-color icons keep their own colors), plus a background box and its outline.
 */
import { PALETTE, swatch, type ColorName } from "../../../engine/theme";
import type { SectionProps } from "../ContextBar";
import { BarGroup, ColorDot, ColorGrid, Popover, PopLabel } from "../parts";

export function IconSection({ editor, sel, tintable }: SectionProps & { tintable: boolean }) {
  const color = sel.color as ColorName | null;
  const p = sel.props;
  // Values shared by every selected icon. A key every icon lacks means its default
  // (fill: none, fillColor: white); a key only some lack means mixed (null).
  const icons = editor.selectedShapes();
  const none = (k: string) => icons.every((s) => !(k in s.props) || (s.props as Record<string, unknown>)[k] === undefined);
  const fill = (typeof p.fill === "string" ? p.fill : none("fill") ? "none" : null) as string | null;
  const fillColor = (typeof p.fillColor === "string" ? p.fillColor : none("fillColor") ? "white" : null) as ColorName | null;
  const strokeColor = (typeof p.strokeColor === "string" ? p.strokeColor : null) as ColorName | null;
  const hasFill = fill !== null && fill !== "none";
  const fillPreview = !hasFill ? null : fill === "white" ? "#ffffff" : fillColor ? swatch(fillColor)[fill === "semi" ? "semi" : "solid"] : null;
  return (
    <BarGroup label="Icon">
      {tintable && (
        <Popover id="icon-color" label="Icon color" button={<ColorDot color={color ? swatch(color).solid : null} />}>
          <PopLabel>Icon color</PopLabel>
          <ColorGrid value={color} onPick={(c) => c && editor.setProps({ color: c }, ["icon"])} />
        </Popover>
      )}
      <Popover id="icon-fill" label="Background" button={<ColorDot color={fillPreview} />}>
        <PopLabel>Background</PopLabel>
        <ColorGrid
          kind={fill === "semi" ? "semi" : "solid"}
          none="No background"
          value={!hasFill ? null : fill === "white" ? "white" : fillColor}
          onPick={(c) => {
            if (!c) editor.setProps({ fill: undefined }, ["icon"]);
            else editor.setProps({ fillColor: c, fill: fill === "semi" ? "semi" : "solid" }, ["icon"]);
          }}
        />
        <div className="ob-cb-seg" role="group" aria-label="Background strength">
          <button type="button" aria-pressed={fill === "semi"} onClick={() => editor.setProps({ fill: "semi" }, ["icon"])}>Light</button>
          <button type="button" aria-pressed={fill === "solid"} onClick={() => editor.setProps({ fill: "solid" }, ["icon"])}>Solid</button>
        </div>
      </Popover>
      <Popover id="icon-outline" label="Outline" button={<ColorDot ring color={strokeColor ? swatch(strokeColor).solid : null} />}>
        <PopLabel>Outline</PopLabel>
        <ColorGrid
          value={strokeColor}
          none="No outline"
          onPick={(c) => editor.setProps({ strokeColor: c ?? undefined }, ["icon"])}
        />
      </Popover>
    </BarGroup>
  );
}
