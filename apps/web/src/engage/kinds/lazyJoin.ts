/**
 * Loads a kind's schema and participant UI on first use (issue #170), so the join page ships
 * only the kinds a session actually runs. Every import here is dynamic: one chunk per kind.
 * Each plan adds one entry below. Must not import canvas.ts, editor.ts or anything under src/app/.
 */
import { getKind, registerKind, type ActivityKind } from "@open-board/schema/engage/registry";
import { joinKinds } from "./joinRegistry";
import type { KindJoinUI } from "./types";

interface Loaded {
  kinds: ActivityKind[];
  ui: KindJoinUI[];
}

const quiz = () =>
  Promise.all([import("@open-board/schema/engage/quiz"), import("./quiz/Participant")]).then(([s, u]) => ({
    kinds: [s.quizKind, s.leaderboardKind],
    ui: [u.quizJoin, u.leaderboardJoin],
  }));

const LOADERS: Record<string, () => Promise<Loaded>> = {
  open: () => Promise.all([import("@open-board/schema/engage/open"), import("./open/Participant")]).then(([s, u]) => ({ kinds: [s.openKind], ui: [u.openJoin] })),
  choice: () => Promise.all([import("@open-board/schema/engage/choice"), import("./choice/Participant")]).then(([s, u]) => ({ kinds: [s.choiceKind], ui: [u.choiceJoin] })),
  wordcloud: () =>
    Promise.all([import("@open-board/schema/engage/wordcloud"), import("./wordcloud/Participant")]).then(([s, u]) => ({ kinds: [s.wordcloudKind], ui: [u.wordcloudJoin] })),
  ranking: () => Promise.all([import("@open-board/schema/engage/ranking"), import("./ranking/Participant")]).then(([s, u]) => ({ kinds: [s.rankingKind], ui: [u.rankingJoin] })),
  points: () => Promise.all([import("@open-board/schema/engage/points"), import("./points/Participant")]).then(([s, u]) => ({ kinds: [s.pointsKind], ui: [u.pointsJoin] })),
  matrix: () => Promise.all([import("@open-board/schema/engage/matrix"), import("./matrix/Participant")]).then(([s, u]) => ({ kinds: [s.matrixKind], ui: [u.matrixJoin] })),
  scale: () => Promise.all([import("@open-board/schema/engage/scale"), import("./scale/Participant")]).then(([s, u]) => ({ kinds: [s.scaleKind], ui: [u.scaleJoin] })),
  qa: () => Promise.all([import("@open-board/schema/engage/qa"), import("./qa/Join")]).then(([s, u]) => ({ kinds: [s.qaKind], ui: [u.qaJoin] })),
  pin: () => Promise.all([import("@open-board/schema/engage/pin"), import("./pin/Participant")]).then(([s, u]) => ({ kinds: [s.pinKind], ui: [u.pinJoin] })),
  quiz,
  leaderboard: quiz,
};

/** Kinds with a loader (registration order is irrelevant). */
export const LAZY_JOIN_KINDS: readonly string[] = Object.keys(LOADERS);

/** Both the kind's schema (registry) and its participant UI are registered. */
export function joinKindReady(kind: string): boolean {
  return !!getKind(kind) && !!joinKinds.get(kind);
}

const pending = new Map<string, Promise<void>>();
/** Kinds whose fetch failed (offline, stale deploy): treated as unknown until a reload. */
const failed = new Set<string>();

/**
 * Load `kind` if it has a loader and isn't ready yet. Returns the (shared) promise while loading;
 * null when the kind is ready, unknown to this build, or its fetch failed. Kinds already in
 * the registry (the board registers every schema) are left as they are.
 */
export function ensureJoinKind(kind: string): Promise<void> | null {
  if (joinKindReady(kind)) return null;
  const load = Object.prototype.hasOwnProperty.call(LOADERS, kind) ? LOADERS[kind] : undefined;
  if (!load || failed.has(kind)) return null;
  let p = pending.get(kind);
  if (!p) {
    p = load()
      .then(({ kinds, ui }) => {
        for (const k of kinds) if (!getKind(k.kind)) registerKind(k);
        for (const u of ui) if (!joinKinds.get(u.kind)) joinKinds.register(u);
        // A loader that did not provide this kind would be re-asked forever: treat as failed.
        if (!joinKindReady(kind)) failed.add(kind);
      })
      .catch(() => {
        failed.add(kind);
      })
      .finally(() => pending.delete(kind));
    pending.set(kind, p);
  }
  return p;
}

/** Tests: forget loads (a suspended registry needs a fresh load). */
export function resetJoinKindLoads(): void {
  pending.clear();
  failed.clear();
}
