/** Font, size, emphasis, alignment, link and text colors. */
import { useEffect, useState } from "react";
import { FONTS } from "@open-board/schema";
import { safeLinkHref } from "../../../../security/links";
import { ACTIVE_THEME, PALETTE, type ColorName } from "../../../engine/theme";
import { FONT_LABEL, FONT_STACKS, fontSizeOf, type FontName } from "../../../engine/textStyle";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarButton, BarGroup, ColorGrid, MenuItem, Popover, PopLabel, Stepper, usePopover } from "../parts";

const TEXT_TYPES = ["sticky", "text", "geo"] as const;
const SIZE_STEPS = [8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96, 128, 160, 200, 256, 320, 400];
const ALIGNS = [
  { id: "start", label: "Align left" },
  { id: "middle", label: "Align center" },
  { id: "end", label: "Align right" },
] as const;

function nextSize(v: number, dir: 1 | -1): number {
  if (dir > 0) return SIZE_STEPS.find((s) => s > v) ?? 400;
  return [...SIZE_STEPS].reverse().find((s) => s < v) ?? 8;
}

export function TextSection({ editor, sel }: SectionProps) {
  const p = sel.props;
  const set = (patch: Record<string, unknown>) => editor.setProps(patch, TEXT_TYPES);
  const only = sel.types.length === 1 ? sel.types[0]! : null;
  // No own font: the theme's font for this kind of object ("Theme font").
  const kind = (only ?? "geo") as "sticky" | "geo" | "text";
  const themeFont = ACTIVE_THEME.typography[kind].font;
  const ownFont = typeof p.font === "string" ? (p.font as FontName) : null;
  const followsTheme = !ownFont && sameAll(sel, "font");
  const font = ownFont ?? (followsTheme ? themeFont : null);
  // Font size: own number, else auto-fit (stickies and shapes), else the text box's size preset.
  const auto = !("fontSize" in p) && sameAll(sel, "fontSize") && only !== "text";
  const size = typeof p.fontSize === "number" ? p.fontSize
    : only === "text" && sel.size && sameAll(sel, "fontSize") ? fontSizeOf(only, { size: sel.size }) : null;
  const flag = (k: string) => p[k] === true;
  const textColor = (p.textColor as ColorName | undefined) ?? null;
  const highlight = (p.highlight as ColorName | undefined) ?? null;
  const align = p.align as string | undefined;

  return (
    <>
      <BarGroup label="Font">
        <Popover id="font" label="Font" wide button={<span className="ob-cb-font" style={{ fontFamily: font ? FONT_STACKS[font] : undefined }}>{font ? FONT_LABEL[font] : "Mixed"}</span>} width={220}>
          <MenuItem label={`Theme font (${FONT_LABEL[themeFont]})`} pressed={followsTheme} onClick={() => set({ font: undefined })}
            icon={<span style={{ fontFamily: FONT_STACKS[themeFont], fontSize: 16 }}>Aa</span>} />
          {FONTS.map((f) => (
            <MenuItem key={f} label={FONT_LABEL[f]} pressed={ownFont === f} onClick={() => set({ font: f })}
              icon={<span style={{ fontFamily: FONT_STACKS[f], fontSize: 16 }}>Aa</span>} />
          ))}
        </Popover>
        <Stepper label="Font size" value={size} min={4} max={400} step={nextSize} onChange={(v) => set({ fontSize: v })}
          auto={auto ? sel.autoFontSize ?? 0 : null} onAuto={only === "text" ? undefined : () => set({ fontSize: undefined })} />
        {only !== "text" && (
          <BarButton label="Auto-fit text to shape" pressed={auto} onClick={() => set({ fontSize: auto ? sel.autoFontSize ?? fontSizeOf(kind, { size: sel.size ?? "m" }) : undefined })}>
            <CbIcon name="autofit" />
          </BarButton>
        )}
      </BarGroup>
      <BarGroup label="Text style">
        <BarButton label="Bold · Ctrl+B" pressed={flag("bold")} onClick={() => set({ bold: flag("bold") ? undefined : true })}><CbIcon name="bold" /></BarButton>
        <BarButton label="Italic · Ctrl+I" pressed={flag("italic")} onClick={() => set({ italic: flag("italic") ? undefined : true })}><CbIcon name="italic" /></BarButton>
        <BarButton label="Underline · Ctrl+U" pressed={flag("underline")} onClick={() => set({ underline: flag("underline") ? undefined : true })}><CbIcon name="underline" /></BarButton>
        <BarButton label="Strikethrough" pressed={flag("strike")} onClick={() => set({ strike: flag("strike") ? undefined : true })}><CbIcon name="strike" /></BarButton>
        <Popover id="align" label="Alignment" button={<CbIcon name={`align-${align ?? "middle"}`} />} width={170}>
          {ALIGNS.map((a) => (
            <MenuItem key={a.id} label={a.label} pressed={align === a.id} icon={<CbIcon name={`align-${a.id}`} />} onClick={() => set({ align: a.id })} />
          ))}
        </Popover>
        <LinkButton editor={editor} sel={sel} />
      </BarGroup>
      <BarGroup label="Text colors">
        <Popover id="text-color" label="Text color" button={<CbIcon name="text-color" color={textColor ? PALETTE[textColor].solid : "#1d1f23"} />}>
          <PopLabel>Text color</PopLabel>
          <ColorGrid value={textColor} none="Automatic" onPick={(c) => set({ textColor: c ?? undefined })} />
        </Popover>
        <Popover id="highlight" label="Highlight" button={<CbIcon name="highlight" color={highlight ? PALETTE[highlight].note : "transparent"} />}>
          <PopLabel>Highlight</PopLabel>
          <ColorGrid kind="note" value={highlight} none="No highlight" onPick={(c) => set({ highlight: c ?? undefined })} />
        </Popover>
      </BarGroup>
    </>
  );
}

/** True when no selected shape has its own value for `key` (all use the default). */
function sameAll(sel: SectionProps["sel"], key: string) {
  return !(key in sel.props);
}

function LinkButton({ editor, sel }: SectionProps) {
  const pop = usePopover("link");
  const current = typeof sel.props.link === "string" ? sel.props.link : "";
  const [draft, setDraft] = useState(current);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (pop.isOpen) {
      setDraft(current);
      setError(false);
    }
  }, [pop.isOpen, current]);
  const normalize = (v: string) => {
    const t = v.trim();
    if (!t) return "";
    return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  };
  const save = () => {
    const v = normalize(draft);
    if (!v) {
      editor.setProps({ link: undefined }, TEXT_TYPES);
      pop.close();
      return;
    }
    if (!safeLinkHref(v)) return setError(true);
    editor.setProps({ link: v }, TEXT_TYPES);
    pop.close();
  };
  const safe = safeLinkHref(current);
  return (
    <Popover id="link" label={current ? "Edit link" : "Add link"} button={<CbIcon name="link" />} width={300}>
      <form
        className="ob-cb-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="ob-pop-label" htmlFor="ob-cb-link">Link</label>
        <input
          id="ob-cb-link"
          className="ob-input"
          type="url"
          inputMode="url"
          placeholder="https://example.com"
          value={draft}
          autoFocus
          aria-invalid={error}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(false);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        />
        {error && <p className="ob-pop-help ob-cb-error">Use a web (http, https) or email (mailto) link.</p>}
        <div className="ob-cb-actions">
          {safe && (
            <a className="ob-pill ob-cb-small" href={safe} target="_blank" rel="noopener noreferrer nofollow">
              <CbIcon name="external" size={16} /> Open
            </a>
          )}
          {current && <button type="button" className="ob-pill ob-cb-small" onClick={() => { editor.setProps({ link: undefined }, TEXT_TYPES); pop.close(); }}>Remove</button>}
          <button type="submit" className="ob-pill ob-pill-primary ob-cb-small">Save</button>
        </div>
      </form>
    </Popover>
  );
}
