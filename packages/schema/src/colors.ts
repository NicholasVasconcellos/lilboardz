/** Board color names. Own module so yjs-free engage code can import them without a cycle. */
import { z } from "zod";

export const COLORS = [
  "yellow", "orange", "red", "pink", "violet", "blue", "light-blue",
  "green", "light-green", "grey", "black", "white",
] as const;
export const Color = z.enum(COLORS);
export type ColorName = (typeof COLORS)[number];
