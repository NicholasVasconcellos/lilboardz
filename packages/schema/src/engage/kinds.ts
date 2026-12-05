/**
 * Production activity kinds. Each plan (02 to 11) adds one import and one line below.
 * Keep one kind per line so parallel branches merge cleanly.
 */
import { registerKind, type ActivityKind } from "./registry";
import { openKind } from "./open";

const PRODUCTION_KINDS: ActivityKind[] = [
  // choiceKind,
  openKind,
];

for (const k of PRODUCTION_KINDS) registerKind(k);
