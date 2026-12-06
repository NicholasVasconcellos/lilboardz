/** Small counting helpers shared by the quick poll (collab.ts) and the choice activity. Pure; no yjs. */

/** Count picks per option position. Positions outside 0..options-1 are ignored. */
export function countPicks(ballots: Iterable<readonly number[]>, options: number): number[] {
  const counts = Array.from({ length: Math.max(0, options) }, () => 0);
  for (const picks of ballots) {
    for (const i of picks) {
      if (Number.isInteger(i) && i >= 0 && i < counts.length) counts[i]!++;
    }
  }
  return counts;
}

/** round(100 * n / respondents); 0 when nobody answered. */
export function sharePercent(n: number, respondents: number): number {
  return respondents > 0 ? Math.round((100 * n) / respondents) : 0;
}
