/**
 * Production activity kinds. Each plan (02 to 11) adds one import and one line below.
 * Keep one kind per line so parallel branches merge cleanly.
 */
import { registerKind, type ActivityKind } from "./registry";
import { choiceKind } from "./choice";
import { matrixKind } from "./matrix";
import { wordcloudKind } from "./wordcloud";
import { rankingKind } from "./ranking";
import { pointsKind } from "./points";
import { openKind } from "./open";
import { scaleKind } from "./scale";
import { qaKind } from "./qa";
import { pinKind } from "./pin";
import { leaderboardKind, quizKind } from "./quiz";

const PRODUCTION_KINDS: ActivityKind[] = [
  choiceKind,
  wordcloudKind,
  rankingKind,
  pointsKind,
  matrixKind,
  openKind,
  scaleKind,
  qaKind,
  pinKind,
  quizKind,
  leaderboardKind,
];

for (const k of PRODUCTION_KINDS) registerKind(k);
