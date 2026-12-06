import { describe, expect, it } from "vitest";
import { QuizDef, aggregateQuiz, standings, type QuizResults } from "@open-board/schema/engage";
import { canvasKinds } from "../canvas";
import { leaderboardCard, leaderboardOps, quizCard, quizOps, quizStatus, svgOps } from "./card";

const def = QuizDef.parse({ kind: "quiz", title: "Q", options: [{ text: "Mars" }, { text: "Jupiter" }, { text: "Venus" }], correct: [1], timeLimitSec: 20 });
const box = { x: 0, y: 0, w: 400, h: 300 };
const stamps = [
  { key: "stamp|a", value: { rev: 0, at: 1, name: "Ana", color: "#112233", data: { option: 1, ms: 2000 } } },
  { key: "stamp|b", value: { rev: 0, at: 1, name: "Bo", data: { option: 0, ms: 1000 } } },
];
const res = (state: "open" | "closed", revealed: boolean): QuizResults =>
  aggregateQuiz(def, [], { revision: 0, state, closedAt: state === "open" ? null : 25_000, revealed, sessionId: "s", extra: stamps, openedAt: 0 });
const texts = (ops: ReturnType<typeof quizOps>) => ops.flatMap((o) => (o.t === "text" ? [o.s] : []));
const env = { ...box, zoom: 1, ink: "#000000", accent: "#0000ff", muted: "#888888", font: () => "12px sans" };

describe("quiz card", () => {
  it("is registered", () => {
    expect(canvasKinds.get("quiz")).toBe(quizCard);
    expect(canvasKinds.get("leaderboard")).toBe(leaderboardCard);
  });
  it("draft, open, locked, revealed texts", () => {
    expect(quizStatus(def, null, 0)).toBe("20 s, speed bonus");
    expect(texts(quizOps(def, res("open", false), box, 8000))[0]).toBe("0:12 · 2 answered");
    expect(texts(quizOps(def, res("closed", false), box))[0]).toBe("Answers locked");
    expect(texts(quizOps(def, res("closed", true), box))[0]).toBe("1 of 2 correct");
  });
  it("never marks the correct answer before the reveal", () => {
    for (const r of [null, res("open", false), res("closed", false)]) expect(texts(quizOps(def, r, box))).not.toContain("✓");
    expect(texts(quizOps(def, res("closed", true), box))).toContain("✓");
  });
  it("SVG escapes option text", () => {
    const d = { ...def, options: [{ text: "<b>x</b>" }, { text: "y" }] };
    const svg = svgOps(quizOps(d, null, box), env);
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;");
  });
  it("long option text is clipped inside the card", () => {
    const d = { ...def, options: [{ text: "x".repeat(80) }, { text: "y" }] };
    for (const o of quizOps(d, null, { ...box, w: 120 })) if (o.t === "text" && o.align !== "right") expect(o.s.length).toBeLessThan(80);
  });
});

describe("leaderboard card", () => {
  const lb = { kind: "leaderboard" as const, title: "L", anonymous: false as const, hideResults: false, presenterCanAnswer: false as const };
  it("empty state", () => {
    expect(texts(leaderboardOps(lb, null, box))).toContain("Scores appear after the first quiz is revealed.");
  });
  it("10 rows max, footer, shared rank", () => {
    const scores = Array.from({ length: 12 }, (_, i) => ({ key: `p${i}`, name: `P${i}`, option: 1, correct: true, ms: 10, points: i < 2 ? 900 : 500 - i }));
    const s = standings("s", [{ sessionId: "s", rev: 0, answered: 12, counts: [0, 12], revealed: true, correctCount: 12, scores, endsAt: null, closedAt: 1 }]);
    const t = texts(leaderboardOps(lb, s, { ...box, h: 600 }));
    expect(t.filter((x) => /^\d+\.$/.test(x))).toHaveLength(10);
    expect(t.slice(0, 2)).toEqual(["1.", "P0"]);
    expect(t.filter((x) => x === "1.")).toHaveLength(2);
    expect(t.at(-1)).toBe("12 players, 1 quiz");
  });
});
