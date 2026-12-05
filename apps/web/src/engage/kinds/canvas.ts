/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { rankingCard } from "./ranking/card";
import { makeUiRegistry, type KindCanvasUI } from "./types";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  // choiceCard,
  rankingCard,
];
for (const k of KINDS) canvasKinds.register(k);
