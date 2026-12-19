/**
 * Participant UI registry (join page and participant panel). Empty until a kind is loaded:
 * `lazyJoin.ts` fills it on first use, `join.ts` registers every kind at once (tests).
 */
import { makeUiRegistry, type KindJoinUI } from "./types";

export const joinKinds = makeUiRegistry<KindJoinUI>();
