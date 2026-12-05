/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { matrixCard } from "./matrix/card";
import { makeUiRegistry, type KindCanvasUI } from "./types";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  // choiceCard,
  matrixCard,
];
for (const k of KINDS) canvasKinds.register(k);
