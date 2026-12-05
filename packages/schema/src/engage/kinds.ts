/**
 * Production activity kinds. Each plan (02 to 11) adds one import and one line below.
 * Keep one kind per line so parallel branches merge cleanly.
 */
import { registerKind, type ActivityKind } from "./registry";
import { choiceKind } from "./choice";
import { pointsKind } from "./points";
import { leaderboardKind, quizKind } from "./quiz";

const PRODUCTION_KINDS: ActivityKind[] = [
  choiceKind,
  pointsKind,
  quizKind,
  leaderboardKind,
];

for (const k of PRODUCTION_KINDS) registerKind(k);
