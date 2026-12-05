/**
 * Whole-record text styling (font, weight, decorations, colors). Shapes
 * without these props render exactly as before.
 */
import type { FONTS } from "@open-board/schema";
import { FONT_FAMILY, FONT_SIZE, onThemeChange, STICKY_FONT, type SizeName } from "./theme";

export type FontName = (typeof FONTS)[number];

/** System font stacks only: the CSP allows no font downloads. */
export const FONT_STACKS: Record<FontName, string> = {
  sans: FONT_FAMILY,
  serif: `Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif`,
  mono: `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`,
  hand: `"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive`,
};

export const FONT_LABEL: Record<FontName, string> = { sans: "Sans", serif: "Serif", mono: "Mono", hand: "Handwritten" };

export interface TextStyle {
  family: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** Cache key for measuring (font, weight, style). */
  key: string;
}

export const PLAIN: TextStyle = { family: FONT_FAMILY, bold: false, italic: false, underline: false, strike: false, key: "" };

// Font stacks follow the active theme.
onThemeChange((t) => {
  Object.assign(FONT_STACKS, t.fonts);
  PLAIN.family = t.fonts.sans;
});

export function textStyleOf(props: Record<string, unknown>): TextStyle {
  const font = typeof props.font === "string" && props.font in FONT_STACKS ? (props.font as FontName) : "sans";
  const bold = props.bold === true;
  const italic = props.italic === true;
  if (font === "sans" && !bold && !italic && props.underline !== true && props.strike !== true) return PLAIN;
  return {
    family: FONT_STACKS[font],
    bold,
    italic,
    underline: props.underline === true,
    strike: props.strike === true,
    key: font === "sans" && !bold && !italic ? "" : `${font}${bold ? "b" : ""}${italic ? "i" : ""}`,
  };
}

/** CSS / canvas font shorthand. */
export function cssFont(px: number, st: TextStyle = PLAIN, weight?: number): string {
  return `${st.italic ? "italic " : ""}${weight ?? (st.bold ? 700 : 400)} ${px}px ${st.family}`;
}

/** Font size in page px for a text-bearing shape. */
export function fontSizeOf(type: string, props: Record<string, unknown>): number {
  if (typeof props.fontSize === "number" && Number.isFinite(props.fontSize)) return props.fontSize;
  const size = (typeof props.size === "string" ? props.size : "m") as SizeName;
  return (type === "sticky" ? STICKY_FONT : FONT_SIZE)[size] ?? 22;
}
