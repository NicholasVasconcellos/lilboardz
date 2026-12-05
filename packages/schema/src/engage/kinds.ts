/**
 * Production activity kinds. Each plan (02 to 11) adds one import and one line below.
 * Keep one kind per line so parallel branches merge cleanly.
 */
import { registerKind, type ActivityKind } from "./registry";
import { qaKind } from "./qa";

const PRODUCTION_KINDS: ActivityKind[] = [
  // choiceKind,
  qaKind,
];

for (const k of PRODUCTION_KINDS) registerKind(k);
