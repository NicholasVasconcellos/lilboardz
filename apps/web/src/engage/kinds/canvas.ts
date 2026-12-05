/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { wordcloudCard } from "./wordcloud/card";
import { pointsCard } from "./points/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  // choiceCard,
  wordcloudCard,
  pointsCard,
];
for (const k of KINDS) canvasKinds.register(k);
