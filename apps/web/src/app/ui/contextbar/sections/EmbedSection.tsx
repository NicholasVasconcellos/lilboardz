/** Web embed: show it live here, open it in a new tab, or turn it back into a note. */
import { EMBED_ANY_URL } from "../../../../config";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarButton, BarGroup } from "../parts";

export function EmbedSection({ editor, sel, openId }: SectionProps & { openId: string | null }) {
  const [s] = editor.selectedShapes();
  if (!s || s.type !== "embed") return null;
  const open = openId === s.id;
  const web = s.props.source.provider === "web";
  const label = open ? "Close embed" : web ? "Show site here" : "Open";
  return (
    <BarGroup label="Embed">
      {(!web || EMBED_ANY_URL) && (
        <BarButton wide pressed={open} label={label} onClick={() => (open ? editor.closeEmbed() : editor.activateEmbed(s.id))}>
          <CbIcon name="play" />
          <span>{label}</span>
        </BarButton>
      )}
      <BarButton label="Open in new tab" onClick={() => editor.openEmbedInTab(s.id)}>
        <CbIcon name="external" />
      </BarButton>
      {!sel.locked && (
        <BarButton label="Turn into note" onClick={() => editor.embedToNote(s.id)}>
          <CbIcon name="convert" />
        </BarButton>
      )}
    </BarGroup>
  );
}
