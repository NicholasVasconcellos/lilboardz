/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { matrixCard } from "./matrix/card";
import { rankingCard } from "./ranking/card";
import { scaleCard } from "./scale/card";
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { choiceCard } from "./choice/card";
import { wordcloudCard } from "./wordcloud/card";
import { pointsCard } from "./points/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  choiceCard,
  wordcloudCard,
  rankingCard,
  pointsCard,
  matrixCard,
  scaleCard,
];
for (const k of KINDS) canvasKinds.register(k);
