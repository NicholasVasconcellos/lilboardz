/**
 * Whole-record text styling (font, weight, decorations, colors) resolved
 * against the active theme's typography. A record without `font` uses the
 * theme's font for its kind of text, so switching theme restyles it.
 */
import type { FONTS, Typography } from "@open-board/schema";
import { ACTIVE_THEME, FONT_FAMILY, FONT_SIZE, onThemeChange, STICKY_FONT, type SizeName } from "./theme";

export type FontName = (typeof FONTS)[number];
/** Where text sits: picks the theme's typography entry. */
export type TextKind = keyof Typography;

/** Font stacks per slot (the active theme's; webfonts must be self-hosted: CSP font-src 'self'). */
export const FONT_STACKS: Record<FontName, string> = {
  sans: FONT_FAMILY,
  serif: `Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif`,
  mono: `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`,
  hand: `"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive`,
};

export const FONT_LABEL: Record<FontName, string> = { sans: "Sans", serif: "Serif", mono: "Mono", hand: "Handwritten" };

export interface TextStyle {
  family: string;
  /** CSS font-weight actually drawn (the theme's bold weight when bold). */
  weight: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** Tracking in em. */
  letterSpacing: number;
  /** Line height as a multiple of the font size. */
  lineHeight: number;
  /** Cache key for measuring and layout (everything that changes glyph widths or line height). */
  key: string;
}

const styleCache = new Map<string, TextStyle>();

function resolve(kind: TextKind, font: FontName | undefined, bold: boolean, italic: boolean, underline: boolean, strike: boolean): TextStyle {
  const ty = ACTIVE_THEME.typography[kind];
  const f = font ?? ty.font;
  const key = `${f}|${bold ? ty.boldWeight : ty.weight}|${italic ? "i" : ""}|${ty.letterSpacing}|${ty.lineHeight}`;
  const ck = `${kind}|${key}|${underline ? "u" : ""}${strike ? "s" : ""}`;
  let st = styleCache.get(ck);
  if (!st) {
    st = {
      family: FONT_STACKS[f], weight: bold ? ty.boldWeight : ty.weight, bold, italic, underline, strike,
      letterSpacing: ty.letterSpacing, lineHeight: ty.lineHeight, key,
    };
    styleCache.set(ck, st);
  }
  return st;
}

/** Label text (frame names, arrow labels): the theme's label typography. Updated in place on theme change. */
export const PLAIN: TextStyle = { ...resolve("label", undefined, false, false, false, false) };

function titleStyle(): TextStyle {
  const t = ACTIVE_THEME.frame.title;
  if (!t) return { ...PLAIN };
  return { ...PLAIN, family: FONT_STACKS[t.font], weight: t.weight, underline: !!t.underline, letterSpacing: 0, key: `title|${t.font}|${t.weight}|${PLAIN.lineHeight}` };
}
/** Frame names (the theme's heading style, else PLAIN). Updated in place on theme change. */
export const FRAME_TITLE: TextStyle = titleStyle();
/** Frame name size multiplier from the theme's frame title (default 1). */
export const frameTitleScale = () => ACTIVE_THEME.frame.title?.scale ?? 1;

// Font stacks and typography follow the active theme.
onThemeChange((t) => {
  Object.assign(FONT_STACKS, t.fonts);
  styleCache.clear();
  Object.assign(PLAIN, resolve("label", undefined, false, false, false, false));
  Object.assign(FRAME_TITLE, titleStyle());
});

const isFont = (v: unknown): v is FontName => typeof v === "string" && v in FONT_STACKS;

/** Style for a record's text. Missing `font` = the theme's font for `kind`. */
export function textStyleOf(props: Record<string, unknown>, kind: TextKind): TextStyle {
  return resolve(kind, isFont(props.font) ? props.font : undefined, props.bold === true, props.italic === true, props.underline === true, props.strike === true);
}

/** The font slot a record's text uses (its own or the theme's). */
export function fontOf(props: Record<string, unknown>, kind: TextKind): FontName {
  return isFont(props.font) ? props.font : ACTIVE_THEME.typography[kind].font;
}

/** CSS / canvas font shorthand. */
export function cssFont(px: number, st: TextStyle = PLAIN, weight?: number): string {
  return `${st.italic ? "italic " : ""}${weight ?? st.weight} ${px}px ${st.family}`;
}

/** Preset font size in page px for a text-bearing shape (its own `fontSize`, else the size preset). */
export function fontSizeOf(type: string, props: Record<string, unknown>): number {
  if (typeof props.fontSize === "number" && Number.isFinite(props.fontSize)) return props.fontSize;
  const size = (typeof props.size === "string" ? props.size : "m") as SizeName;
  return (type === "sticky" ? STICKY_FONT : FONT_SIZE)[size] ?? 22;
}

/** True when the shape's text auto-fits its box (no explicit `fontSize`). */
export const isAutoFit = (props: Record<string, unknown>) => typeof props.fontSize !== "number";
