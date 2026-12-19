/**
 * Pure graph helpers over arrow bindings: which shapes an arrow links, in which
 * direction, and how a flow spreads downstream from some start shapes.
 *
 * Shared by the app (flow play-through, select connected / downstream) and the
 * MCP server (`get_flow`, `find_shapes.connectedTo`). No DOM, no Yjs, no zod at runtime.
 */
import type { Arrowhead, BindingRecord } from "./index";

type BindingLike = Pick<BindingRecord, "id" | "fromId" | "toId" | "terminal">;
interface Heads { arrowheadStart: Arrowhead; arrowheadEnd: Arrowhead }

export interface GraphSource {
  bindings: Iterable<BindingLike>;
  /** Head styles of an arrow. undefined = not an arrow, missing or hidden: the edge is dropped. */
  arrow(id: string): Heads | undefined;
  /** false = not a usable node (missing, an arrow, hidden): that end counts as unattached. Default: always true. */
  node?(id: string): boolean;
}

export interface GraphEdge {
  arrowId: string;
  /** Tail node (where the flow leaves). For undirected edges: the start terminal. */
  from?: string;
  /** Head node. For undirected edges: the end terminal. */
  to?: string;
  directed: boolean;
  /** true when `from` is the arrow's end terminal (drawn backwards). */
  reversed: boolean;
}

export interface Graph {
  edges: GraphEdge[];
  byNode: Map<string, GraphEdge[]>;
  byArrow: Map<string, GraphEdge>;
}

/** One walk along an arrow. `to` is undefined when the far end is loose. */
export interface Hop { arrow: string; from: string; to?: string }
export interface FlowStep { nodes: string[]; arrows: Hop[]; backArrows: Hop[]; deadEnds: Hop[] }
export interface FlowOrder { start: string[]; steps: FlowStep[]; truncated: boolean }
export interface FlowOptions {
  /** Sort key for siblings; default id order. */
  pos?: (id: string) => { x: number; y: number } | undefined;
  /** Most steps, including step 0. Default FLOW_MAX_STEPS. */
  maxSteps?: number;
  /** Most nodes + arrows visited. Default FLOW_MAX_ITEMS. */
  maxItems?: number;
}

export const FLOW_MAX_STEPS = 2000;
/** Kept equal to MAX_RECORDS (asserted in graph.test.ts; not imported to avoid a runtime cycle). */
export const FLOW_MAX_ITEMS = 20_000;

const HEAD_RANK: Record<Arrowhead, number> = { none: 0, dot: 1, arrow: 2 };

/** The end with the stronger head (arrow > dot > none) is the head. Equal heads: two-way. */
export function edgeDirection(a: Heads): "forward" | "reverse" | "none" {
  const s = HEAD_RANK[a.arrowheadStart] ?? 0;
  const e = HEAD_RANK[a.arrowheadEnd] ?? 0;
  return e > s ? "forward" : s > e ? "reverse" : "none";
}

function makeEdge(arrowId: string, start: string | undefined, end: string | undefined, heads: Heads): GraphEdge | null {
  if (start === undefined && end === undefined) return null;
  const dir = edgeDirection(heads);
  if (dir === "reverse") return { arrowId, from: end, to: start, directed: true, reversed: true };
  return { arrowId, from: start, to: end, directed: dir === "forward", reversed: false };
}

/**
 * arrow id -> the binding on each of its terminals. Several bindings on one terminal
 * (a merge race): the lowest binding id wins, so every peer and the MCP server agree.
 */
export function arrowEndsMap<B extends BindingLike>(bindings: Iterable<B>): Map<string, { start?: B; end?: B }> {
  const out = new Map<string, { start?: B; end?: B }>();
  for (const b of bindings) {
    if (b.terminal !== "start" && b.terminal !== "end") continue;
    let e = out.get(b.fromId);
    if (!e) out.set(b.fromId, (e = {}));
    const cur = e[b.terminal];
    if (!cur || b.id < cur.id) e[b.terminal] = b;
  }
  return out;
}

function endsOf(e: { start?: BindingLike; end?: BindingLike } | undefined, node: GraphSource["node"]): { start?: string; end?: string } {
  const ok = (id: string | undefined) => (id !== undefined && (!node || node(id)) ? id : undefined);
  return { start: ok(e?.start?.toId), end: ok(e?.end?.toId) };
}

/** The edge of one arrow, from that arrow's bindings only (cheap; no full graph). */
export function edgeOf(arrowId: string, bindings: Iterable<BindingLike>, src: Pick<GraphSource, "arrow" | "node">): GraphEdge | null {
  const heads = src.arrow(arrowId);
  if (!heads) return null;
  const mine = [...bindings].filter((b) => b.fromId === arrowId);
  const { start, end } = endsOf(arrowEndsMap(mine).get(arrowId), src.node?.bind(src));
  return makeEdge(arrowId, start, end, heads);
}

/** Every arrow with at least one usable end, sorted by arrow id. */
export function graphEdges(src: GraphSource): GraphEdge[] {
  const node = src.node?.bind(src);
  const out: GraphEdge[] = [];
  for (const [arrowId, ends] of arrowEndsMap(src.bindings)) {
    const heads = src.arrow(arrowId);
    if (!heads) continue;
    const { start, end } = endsOf(ends, node);
    const e = makeEdge(arrowId, start, end, heads);
    if (e) out.push(e);
  }
  return out.sort((a, b) => cmpStr(a.arrowId, b.arrowId));
}

export function buildGraph(edges: readonly GraphEdge[]): Graph {
  const byNode = new Map<string, GraphEdge[]>();
  const byArrow = new Map<string, GraphEdge>();
  const add = (id: string | undefined, e: GraphEdge) => {
    if (id === undefined) return;
    let l = byNode.get(id);
    if (!l) byNode.set(id, (l = []));
    l.push(e);
  };
  for (const e of edges) {
    byArrow.set(e.arrowId, e);
    add(e.from, e);
    // A self-loop is listed once for its node.
    if (e.to !== e.from) add(e.to, e);
  }
  return { edges: [...edges], byNode, byArrow };
}

/** Hops leaving nodeId: directed edges whose tail it is, plus undirected edges touching it (far side as `to`). */
export function outgoing(g: Graph, nodeId: string): Hop[] {
  const out: Hop[] = [];
  for (const e of g.byNode.get(nodeId) ?? []) {
    if (e.from === nodeId) out.push({ arrow: e.arrowId, from: nodeId, to: e.to });
    else if (!e.directed && e.to === nodeId) out.push({ arrow: e.arrowId, from: nodeId, to: e.from });
  }
  return out;
}

/** Hops arriving at nodeId (mirror of outgoing). Edges with a loose tail are left out. */
export function incoming(g: Graph, nodeId: string): Hop[] {
  const out: Hop[] = [];
  for (const e of g.byNode.get(nodeId) ?? []) {
    if (e.to === nodeId && e.from !== undefined) out.push({ arrow: e.arrowId, from: e.from, to: nodeId });
    else if (!e.directed && e.from === nodeId && e.to !== undefined) out.push({ arrow: e.arrowId, from: e.to, to: nodeId });
  }
  return out;
}

/**
 * Where flows start: nodes with at least one directed arrow leaving and no directed
 * arrow coming in. Nodes linked only by two-way arrows are not sources. Sorted by id.
 */
export function sources(g: Graph, within?: (id: string) => boolean): string[] {
  const out: string[] = [];
  for (const [id, edges] of g.byNode) {
    if (within && !within(id)) continue;
    let leaves = false, enters = false;
    for (const e of edges) {
      if (!e.directed) continue;
      if (e.from === id) leaves = true;
      if (e.to === id) enters = true;
    }
    if (leaves && !enters) out.push(id);
  }
  return out.sort(cmpStr);
}

function walk(g: Graph, startIds: readonly string[], next: (id: string) => Hop[]): { nodes: string[]; arrows: string[] } {
  const nodes: string[] = [];
  const seen = new Set<string>();
  const arrows = new Set<string>();
  for (const id of startIds) {
    if (!seen.has(id) && g.byNode.has(id)) {
      seen.add(id);
      nodes.push(id);
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    for (const h of next(nodes[i]!)) {
      arrows.add(h.arrow);
      if (h.to !== undefined && !seen.has(h.to)) {
        seen.add(h.to);
        nodes.push(h.to);
      }
    }
  }
  return { nodes, arrows: [...arrows] };
}

/** Everything reachable along arrow direction, start ids included (only ids that have arrows). */
export function downstream(g: Graph, startIds: readonly string[]): { nodes: string[]; arrows: string[] } {
  return walk(g, startIds, (id) => outgoing(g, id));
}

/** The whole connected component(s), ignoring direction. */
export function connected(g: Graph, startIds: readonly string[]): { nodes: string[]; arrows: string[] } {
  return walk(g, startIds, (id) =>
    (g.byNode.get(id) ?? []).map((e) => ({ arrow: e.arrowId, from: id, to: e.from === id ? e.to : e.from })),
  );
}

/**
 * Breadth-first waves from the start nodes. Step 0 is the start nodes; each next
 * step holds every arrow leaving the previous step's nodes and the new nodes they reach.
 * Each arrow is walked once; arrows into already reached nodes are back arrows,
 * one-way arrows with a loose head are dead ends. Two-way arrows with a loose end are
 * skipped (they lead nowhere), so they never start a flow on their own.
 */
export function flowOrder(g: Graph, startIds: readonly string[], opts: FlowOptions = {}): FlowOrder {
  const maxSteps = Math.max(1, opts.maxSteps ?? FLOW_MAX_STEPS);
  const maxItems = Math.max(1, opts.maxItems ?? FLOW_MAX_ITEMS);
  const pos = opts.pos;
  const nodeCmp = (a: string, b: string) => {
    const pa = pos?.(a), pb = pos?.(b);
    if (pa && pb) return pa.y - pb.y || pa.x - pb.x || cmpStr(a, b);
    if (pa) return -1;
    if (pb) return 1;
    return cmpStr(a, b);
  };
  const hopCmp = (a: Hop, b: Hop) => {
    if (a.to !== b.to) {
      if (a.to === undefined) return 1;
      if (b.to === undefined) return -1;
      const c = nodeCmp(a.to, b.to);
      if (c) return c;
    }
    return cmpStr(a.arrow, b.arrow);
  };

  const start = [...new Set(startIds)].filter((id) => g.byNode.has(id)).sort(nodeCmp);
  if (!start.length) return { start: [], steps: [], truncated: false };
  const visited = new Set<string>(start);
  const used = new Set<string>();
  const steps: FlowStep[] = [{ nodes: start, arrows: [], backArrows: [], deadEnds: [] }];
  let items = start.length;
  let truncated = items > maxItems;
  while (!truncated) {
    const prev = steps[steps.length - 1]!;
    const step: FlowStep = { nodes: [], arrows: [], backArrows: [], deadEnds: [] };
    const fresh = new Set<string>();
    outer: for (const id of prev.nodes) {
      for (const h of outgoing(g, id)) {
        if (used.has(h.arrow)) continue;
        if (h.to === undefined && !g.byArrow.get(h.arrow)?.directed) continue;
        if (items >= maxItems) {
          truncated = true;
          break outer;
        }
        used.add(h.arrow);
        items++;
        if (h.to === undefined) step.deadEnds.push(h);
        else if (visited.has(h.to) && !fresh.has(h.to)) step.backArrows.push(h);
        else {
          step.arrows.push(h);
          if (!fresh.has(h.to)) {
            if (items >= maxItems) {
              truncated = true;
              step.arrows.pop();
              break outer;
            }
            fresh.add(h.to);
            visited.add(h.to);
            step.nodes.push(h.to);
            items++;
          }
        }
      }
    }
    if (!step.nodes.length && !step.arrows.length && !step.backArrows.length && !step.deadEnds.length) break;
    if (steps.length >= maxSteps) {
      truncated = true;
      break;
    }
    step.nodes.sort(nodeCmp);
    step.arrows.sort(hopCmp);
    step.backArrows.sort(hopCmp);
    step.deadEnds.sort(hopCmp);
    steps.push(step);
  }
  return { start, steps, truncated };
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
