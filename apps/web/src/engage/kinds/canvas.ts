/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { qaCard } from "./qa/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  // choiceCard,
  qaCard,
];
for (const k of KINDS) canvasKinds.register(k);
