import { describe, expect, it } from "vitest";
import {
  FLOW_MAX_ITEMS, arrowEndsMap, buildGraph, connected, downstream, edgeDirection, edgeOf, flowOrder, graphEdges, incoming, outgoing, sources,
  type GraphSource,
} from "./graph";
import { MAX_RECORDS, type Arrowhead } from "./index";

type Heads = { arrowheadStart: Arrowhead; arrowheadEnd: Arrowhead };
const FWD: Heads = { arrowheadStart: "none", arrowheadEnd: "arrow" };
const REV: Heads = { arrowheadStart: "arrow", arrowheadEnd: "none" };
const TWO: Heads = { arrowheadStart: "none", arrowheadEnd: "none" };

/** Tiny board: arrows as [id, start?, end?, heads]. */
function board(arrows: Array<[string, string | undefined, string | undefined, Heads?]>, nodes?: string[]): GraphSource {
  const bindings: Array<{ id: string; fromId: string; toId: string; terminal: "start" | "end" }> = [];
  const heads = new Map<string, Heads>();
  for (const [id, s, e, h] of arrows) {
    heads.set(id, h ?? FWD);
    if (s) bindings.push({ id: `b:${id}:s`, fromId: id, toId: s, terminal: "start" });
    if (e) bindings.push({ id: `b:${id}:e`, fromId: id, toId: e, terminal: "end" });
  }
  return { bindings, arrow: (id) => heads.get(id), node: nodes ? (id) => nodes.includes(id) : undefined };
}
const graph = (...a: Parameters<typeof board>) => buildGraph(graphEdges(board(...a)));
const ids = (hops: Array<{ arrow: string }>) => hops.map((h) => h.arrow);

describe("edgeDirection", () => {
  it("arrow end only is forward; arrow start only is reverse; dot vs arrow follows the arrow", () => {
    expect(edgeDirection(FWD)).toBe("forward");
    expect(edgeDirection(REV)).toBe("reverse");
    expect(edgeDirection({ arrowheadStart: "dot", arrowheadEnd: "arrow" })).toBe("forward");
    expect(edgeDirection({ arrowheadStart: "arrow", arrowheadEnd: "dot" })).toBe("reverse");
    expect(edgeDirection({ arrowheadStart: "none", arrowheadEnd: "dot" })).toBe("forward");
  });
  it("none/none, arrow/arrow, dot/dot are undirected", () => {
    for (const h of ["none", "arrow", "dot"] as const) expect(edgeDirection({ arrowheadStart: h, arrowheadEnd: h })).toBe("none");
  });
});

describe("buildGraph", () => {
  it("lists a self-loop once for its node and parallel arrows each once", () => {
    const g = graph([["a1", "A", "A"], ["a2", "A", "B"], ["a3", "A", "B"]]);
    expect(g.byNode.get("A")!.map((e) => e.arrowId)).toEqual(["a1", "a2", "a3"]);
    expect(g.byNode.get("B")!.map((e) => e.arrowId)).toEqual(["a2", "a3"]);
  });
});

describe("graphEdges", () => {
  it("builds from/to from start and end bindings", () => {
    expect(graphEdges(board([["a1", "A", "B"]]))).toEqual([{ arrowId: "a1", from: "A", to: "B", directed: true, reversed: false }]);
  });
  it("reversed arrow swaps from/to and sets reversed", () => {
    expect(graphEdges(board([["a1", "A", "B", REV]]))).toEqual([{ arrowId: "a1", from: "B", to: "A", directed: true, reversed: true }]);
  });
  it("drops arrows the source does not know; treats a non-node target as a loose end; drops edges with no ends", () => {
    const src = board([["a1", "A", "X"], ["a2", "X", undefined]], ["A", "B"]);
    src.bindings = [...src.bindings, { id: "b:z", fromId: "ghost", toId: "A", terminal: "start" }];
    expect(graphEdges(src)).toEqual([{ arrowId: "a1", from: "A", to: undefined, directed: true, reversed: false }]);
  });
  it("duplicate bindings for one terminal keep the lowest binding id; output is sorted by arrow id", () => {
    const src = board([["a2", "A", "B"], ["a1", "C", "D"]]);
    src.bindings = [{ id: "b:0", fromId: "a2", toId: "Z", terminal: "end" }, ...src.bindings];
    const e = graphEdges(src);
    expect(e.map((x) => x.arrowId)).toEqual(["a1", "a2"]);
    expect(e[1]!.to).toBe("Z");
  });
  it("edgeOf matches graphEdges for one arrow", () => {
    const src = board([["a1", "A", "B", REV], ["a2", "B", "C"]]);
    expect(edgeOf("a1", src.bindings, src)).toEqual(graphEdges(src)[0]);
    expect(edgeOf("nope", src.bindings, src)).toBeNull();
  });
});

describe("arrowEndsMap", () => {
  it("maps each arrow to its start/end binding; duplicates keep the lowest id whatever the order", () => {
    const bs = [
      { id: "b:9", fromId: "a1", toId: "B", terminal: "end" as const },
      { id: "b:1", fromId: "a1", toId: "A", terminal: "start" as const },
      { id: "b:3", fromId: "a1", toId: "C", terminal: "end" as const },
      { id: "b:5", fromId: "a2", toId: "D", terminal: "end" as const },
      { id: "b:7", fromId: "a1", toId: "Z", terminal: "end" as const },
    ];
    for (const list of [bs, [...bs].reverse()]) {
      const m = arrowEndsMap(list);
      expect(m.get("a1")!.start!.toId).toBe("A");
      expect(m.get("a1")!.end!.id).toBe("b:3");
      expect(m.get("a2")).toEqual({ end: bs[3] });
    }
  });
});

describe("outgoing / incoming", () => {
  it("directed, undirected (both sides), self-loop returned once", () => {
    const g = graph([["a1", "A", "B"], ["a2", "B", "C", TWO], ["a3", "C", "C"]]);
    expect(outgoing(g, "A")).toEqual([{ arrow: "a1", from: "A", to: "B" }]);
    expect(outgoing(g, "B")).toEqual([{ arrow: "a2", from: "B", to: "C" }]);
    expect(outgoing(g, "C")).toEqual([{ arrow: "a2", from: "C", to: "B" }, { arrow: "a3", from: "C", to: "C" }]);
    expect(incoming(g, "B")).toEqual([{ arrow: "a1", from: "A", to: "B" }, { arrow: "a2", from: "C", to: "B" }]);
    expect(incoming(g, "A")).toEqual([]);
    expect(ids(incoming(g, "C"))).toEqual(["a2", "a3"]);
  });
});

describe("sources", () => {
  it("in-degree 0 with an outgoing hop; isolated and undirected-only nodes are not sources; within filter", () => {
    const g = graph([["a1", "A", "B"], ["a2", "C", "D", TWO], ["a3", "E", "B"], ["a4", "F", undefined]]);
    expect(sources(g)).toEqual(["A", "E", "F"]);
    expect(sources(g, (id) => id !== "A")).toEqual(["E", "F"]);
  });
});

describe("downstream / connected", () => {
  it("downstream follows direction, includes start, stops on cycles", () => {
    const g = graph([["a1", "A", "B"], ["a2", "B", "C"], ["a3", "C", "A"], ["a4", "X", "B"]]);
    const d = downstream(g, ["B"]);
    expect(d.nodes).toEqual(["B", "C", "A"]);
    expect(d.arrows.sort()).toEqual(["a1", "a2", "a3"]);
  });
  it("connected ignores direction, returns the whole component", () => {
    const g = graph([["a1", "A", "B"], ["a2", "C", "B"], ["a3", "Q", "R"]]);
    const c = connected(g, ["A"]);
    expect(c.nodes.sort()).toEqual(["A", "B", "C"]);
    expect(c.arrows.sort()).toEqual(["a1", "a2"]);
  });
});

describe("flowOrder", () => {
  it("linear chain gives one node per step", () => {
    const o = flowOrder(graph([["a1", "A", "B"], ["a2", "B", "C"]]), ["A"]);
    expect(o.steps.map((s) => s.nodes)).toEqual([["A"], ["B"], ["C"]]);
    expect(o.truncated).toBe(false);
  });
  it("fork advances both branches in the same step", () => {
    const o = flowOrder(graph([["a1", "A", "B"], ["a2", "A", "C"], ["a3", "B", "D"], ["a4", "C", "E"]]), ["A"]);
    expect(o.steps.map((s) => s.nodes)).toEqual([["A"], ["B", "C"], ["D", "E"]]);
  });
  it("merge visits the shared node once and lists both arrows", () => {
    const o = flowOrder(graph([["a1", "A", "B"], ["a2", "A", "C"], ["a3", "B", "D"], ["a4", "C", "D"]]), ["A"]);
    expect(o.steps[2]!.nodes).toEqual(["D"]);
    expect(ids(o.steps[2]!.arrows)).toEqual(["a3", "a4"]);
    expect(o.steps).toHaveLength(3);
  });
  it("cycle reports the closing arrow as a back arrow and terminates", () => {
    const o = flowOrder(graph([["a1", "A", "B"], ["a2", "B", "A"]]), ["A"]);
    expect(o.steps).toHaveLength(3);
    expect(ids(o.steps[2]!.backArrows)).toEqual(["a2"]);
    expect(o.steps[2]!.nodes).toEqual([]);
  });
  it("self-loop is a back arrow", () => {
    const o = flowOrder(graph([["a1", "A", "A"]]), ["A"]);
    expect(ids(o.steps[1]!.backArrows)).toEqual(["a1"]);
  });
  it("undirected edge is walked once, from whichever side is reached first", () => {
    const o = flowOrder(graph([["a1", "A", "B"], ["a2", "C", "B", TWO], ["a3", "A", "C"]]), ["A"]);
    // A -> B, A -> C in step 1; a2 walked once in step 2 (from B, C already reached).
    const all = o.steps.flatMap((s) => [...s.arrows, ...s.backArrows]).map((h) => h.arrow);
    expect(all.filter((a) => a === "a2")).toHaveLength(1);
    expect(ids(o.steps[2]!.backArrows)).toEqual(["a2"]);
  });
  it("loose-ended arrow is a dead end", () => {
    const o = flowOrder(graph([["a1", "A", undefined]]), ["A"]);
    expect(o.steps[1]!.deadEnds).toEqual([{ arrow: "a1", from: "A", to: undefined }]);
  });
  it("two-way arrow with a loose end is skipped: no dead end, no flow from it alone", () => {
    expect(flowOrder(graph([["a1", "A", undefined, TWO]]), ["A"]).steps).toHaveLength(1);
    expect(flowOrder(graph([["a1", undefined, "A", TWO]]), ["A"]).steps).toHaveLength(1);
    const o = flowOrder(graph([["a1", "A", "B"], ["a2", "A", undefined, TWO], ["a3", "A", "C", TWO]]), ["A"]);
    expect(ids(o.steps[1]!.arrows)).toEqual(["a1", "a3"]);
    expect(o.steps[1]!.deadEnds).toEqual([]);
  });
  it("multiple start nodes are wave 0", () => {
    const o = flowOrder(graph([["a1", "A", "C"], ["a2", "B", "C"]]), ["B", "A", "A"]);
    expect(o.start).toEqual(["A", "B"]);
    expect(o.steps[1]!.nodes).toEqual(["C"]);
  });
  it("unknown start id gives no steps", () => {
    expect(flowOrder(graph([["a1", "A", "B"]]), ["nope"])).toEqual({ start: [], steps: [], truncated: false });
  });
  it("sibling order uses pos (y, x) then id, and is stable across input order", () => {
    const P: Record<string, { x: number; y: number }> = { B: { x: 0, y: 100 }, C: { x: 0, y: 0 }, D: { x: -50, y: 0 } };
    const arrows: Array<[string, string, string]> = [["a1", "A", "B"], ["a2", "A", "C"], ["a3", "A", "D"]];
    const o1 = flowOrder(graph(arrows), ["A"], { pos: (id) => P[id] });
    const o2 = flowOrder(graph([...arrows].reverse()), ["A"], { pos: (id) => P[id] });
    expect(o1.steps[1]!.nodes).toEqual(["D", "C", "B"]);
    expect(o2).toEqual(o1);
    expect(flowOrder(graph(arrows), ["A"]).steps[1]!.nodes).toEqual(["B", "C", "D"]);
  });
  it("maxSteps and maxItems set truncated", () => {
    const chain = graph([["a1", "A", "B"], ["a2", "B", "C"], ["a3", "C", "D"]]);
    const s = flowOrder(chain, ["A"], { maxSteps: 2 });
    expect(s.steps).toHaveLength(2);
    expect(s.truncated).toBe(true);
    const i = flowOrder(chain, ["A"], { maxItems: 4 });
    expect(i.truncated).toBe(true);
    const visited = i.steps.reduce((n, st) => n + st.nodes.length + st.arrows.length, 0);
    expect(visited).toBeLessThanOrEqual(4);
  });
  it("a step the item cap cuts partway is kept, not dropped", () => {
    const fork = graph([["a1", "A", "B"], ["a2", "A", "C"], ["a3", "A", "D"]]);
    const o = flowOrder(fork, ["A"], { maxItems: 3 });
    expect(o.truncated).toBe(true);
    expect(o.steps).toHaveLength(2);
    expect(o.steps[1]!.nodes).toEqual(["B"]);
    expect(o.steps[1]!.arrows.map((h) => h.arrow)).toEqual(["a1"]);
  });
  it("FLOW_MAX_ITEMS equals MAX_RECORDS", () => {
    expect(FLOW_MAX_ITEMS).toBe(MAX_RECORDS);
  });
});
