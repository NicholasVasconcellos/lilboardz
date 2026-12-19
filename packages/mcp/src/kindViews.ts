/**
 * Per-kind MCP views (plans 04 §6, 06 §6, 07 §6): an extra line for the respond_activity
 * description, a friendlier answer shape, and kind-specific fields for get_activity_results.
 * Kinds without an entry use the generic shapes only.
 */
import {
  MatrixResults, WordCloudResults, avgPosition, bordaPoints, matrixQuadrant, matrixRows, rankingView,
  type MatrixDef, type MatrixResponse, type Quadrant, type RankingDef, type WordCloudDef,
} from '@open-board/schema/engage';

export interface KindView {
  /** Appended to the kind's line in the respond_activity description (examples keep the stored shape). */
  hint?: string;
  /** A friendlier answer shape converted to the stored response, or undefined to pass the input on as is. Throws with a message. */
  input?(def: any, input: unknown): unknown;
  /**
   * Kind-specific top-level fields for get_activity_results. `results` is what the call returns as
   * results (live or snapshot, possibly null); `mine` is this caller's own answer data, if any.
   */
  results?(def: any, results: unknown, mine: unknown): Record<string, unknown>;
}

const QUADRANT_KEYS: Record<Quadrant, string> = { tl: 'topLeft', tr: 'topRight', bl: 'bottomLeft', br: 'bottomRight' };
const r1 = (v: number) => Math.round(v * 10) / 10;

const wordcloud: KindView = {
  results(def: WordCloudDef, results) {
    const r = WordCloudResults.safeParse(results);
    return {
      words: r.success ? r.data.words.slice(0, def.maxWords).map((w) => ({ word: w.text, count: w.count })) : [],
      hidden: def.hidden,
      merges: def.merges,
    };
  },
};

const ranking: KindView = {
  results(def: RankingDef, results) {
    const v = rankingView(def, results);
    const n = def.items.length;
    return {
      voters: v.voters,
      method: 'Average position, best first. On a partial ranking the unranked items share the remaining positions. Equal to a Borda count.',
      ranking: v.rows.map((r) => ({
        rank: r.rank, tied: r.tied, id: r.id, text: r.text,
        averagePosition: r.row ? r1(avgPosition(r.row, v.voters) ?? 0) : null,
        points: r.row ? bordaPoints(r.row, v.voters, n) : null,
        rankedBy: r.row?.ranked ?? 0,
        firstPlace: r.row?.dist[0] ?? 0,
        positions: r.row?.dist ?? [],
      })),
    };
  },
};
const matrix: KindView = {
  hint: ' (or by 0-based item index: {"places":[{"item":0,"x":70,"y":85}]}, x and y 0-100, y bottom to top)',
  input(def: MatrixDef, input) {
    const places = (input as { places?: unknown } | null)?.places;
    if (!Array.isArray(places) || !places.some((p) => typeof p === 'object' && p !== null && !Array.isArray(p))) return undefined;
    const seen = new Set<number>();
    return {
      places: places.map((p) => {
        const { item, x, y } = (p ?? {}) as { item?: unknown; x?: unknown; y?: unknown };
        if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item >= def.items.length) {
          throw new Error(`item must be an index from 0 to ${def.items.length - 1}`);
        }
        if (seen.has(item)) throw new Error('each item can be placed once');
        seen.add(item);
        return [def.items[item]!.id, x, y];
      }),
    };
  },
  results(def: MatrixDef, results, mine) {
    const parsed = MatrixResults.safeParse(results);
    const index = new Map(def.items.map((it, i) => [it.id, i]));
    const own = (mine as MatrixResponse | undefined)?.places;
    return {
      items: matrixRows(def, parsed.success ? parsed.data : null).map(({ item, index: i, r }) => {
        const q = r ? matrixQuadrant(r.x!, r.y!) : null;
        return {
          index: i, id: item.id, text: item.text, answers: r?.n ?? 0, x: r?.x ?? null, y: r?.y ?? null,
          spreadX: r?.sx ?? 0, spreadY: r?.sy ?? 0,
          quadrant: q ? QUADRANT_KEYS[q] : null, quadrantLabel: q ? def.quadrants[q] || null : null,
        };
      }),
      yourAnswer: Array.isArray(own) ? own.filter(([id]) => index.has(id)).map(([id, x, y]) => ({ item: index.get(id)!, x, y })) : null,
    };
  },
};

const scale: KindView = {
  hint: ' (or ratings by statement position: {"ratings":[4,null]}, null skips one)',
};

const VIEWS: Record<string, KindView> = { wordcloud, ranking, matrix, scale };

export function kindView(kind: unknown): KindView | undefined {
  return typeof kind === 'string' && Object.hasOwn(VIEWS, kind) ? VIEWS[kind] : undefined;
}
