import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Glass — STUB. Owned by the "Build glassmorphism theme" thread: replace the spread with real tokens.
 * Spec: /mnt/project-files/themes/theme-specs.md (section "Glass").
 */
export const glass: BoardTheme = {
  ...classic,
  id: "glass",
  name: "Glass",
  description: "Frosted translucent panels on a soft gradient. Calm and professional.",
  mode: "light",
};
