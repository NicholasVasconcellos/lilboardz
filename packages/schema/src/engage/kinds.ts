/**
 * Production activity kinds. Each plan (02 to 11) adds one import and one line below.
 * Keep one kind per line so parallel branches merge cleanly.
 */
import { registerKind, type ActivityKind } from "./registry";
import { choiceKind } from "./choice";
import { wordcloudKind } from "./wordcloud";
import { pointsKind } from "./points";

const PRODUCTION_KINDS: ActivityKind[] = [
  choiceKind,
  wordcloudKind,
  pointsKind,
];

let offs = PRODUCTION_KINDS.map((k) => registerKind(k));

/** Tests only: unregister every production kind. Returns a function that registers them again. */
export function withoutProductionKinds(): () => void {
  offs.forEach((off) => off());
  offs = [];
  return () => {
    offs.forEach((off) => off());
    offs = PRODUCTION_KINDS.map((k) => registerKind(k));
  };
}
