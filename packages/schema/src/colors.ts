/** Board colors. Own module so yjs-free engage code can import them without a cycle. */
import { z } from "zod";

export const COLORS = [
  "yellow", "orange", "red", "pink", "violet", "blue", "light-blue",
  "green", "light-green", "grey", "black", "white",
] as const;
export type NamedColor = (typeof COLORS)[number];
export type ColorName = NamedColor;
/** Palette names only (engage activities use these; they follow the theme). */
export const Color = z.enum(COLORS);
export const ColorNameSchema = Color;
/** Custom color: lowercase or uppercase `#rrggbb`. */
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export type HexColor = `#${string}`;
/** A palette name (follows the board theme) or a fixed custom `#rrggbb` color. */
export type ColorValue = NamedColor | HexColor;
export const isHexColor = (v: unknown): v is HexColor => typeof v === "string" && HEX_COLOR_RE.test(v);
/** Board shape colors (exported as `Color` from the schema entry). */
export const ColorValueSchema = z.union([z.enum(COLORS), z.string().regex(HEX_COLOR_RE, "expected a palette color name or #rrggbb") as unknown as z.ZodType<HexColor>]);
