import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Dark — STUB. Owned by the "Build dark theme" thread: replace the spread with real tokens.
 * Spec: /mnt/project-files/themes/theme-specs.md (section "Dark").
 */
export const dark: BoardTheme = {
  ...classic,
  id: "dark",
  name: "Dark",
  description: "Low-glare charcoal canvas with luminous accents.",
  mode: "dark",
};
