/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { choiceCard } from "./choice/card";
import { pointsCard } from "./points/card";
import { leaderboardCard, quizCard } from "./quiz/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  choiceCard,
  pointsCard,
  quizCard,
  leaderboardCard,
];
for (const k of KINDS) canvasKinds.register(k);
