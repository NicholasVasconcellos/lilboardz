import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { useState } from "react";
import { act } from "react";
import { classic, THEMES } from "@open-board/schema";
import {
  MAX_SCALE_STATEMENTS, SCALE_COLORS, SCALE_PRESETS, ScaleDef, aggregateScale,
  type ScaleResponse, type ScaleResults,
} from "@open-board/schema/engage";
import { render, click, type, byText } from "../../../test/render";
import { ACTIVE_THEME, PALETTE, setActiveTheme } from "../../../app/engine/theme";
import { layoutActivity } from "../../../app/engine/activityCard";
import { scaleCard, scaleCardLayout } from "./card";
import { ScaleEditor, SCALE_EDITOR_COPY, scaleEditor } from "./Editor";
import { ScaleParticipant, ScaleParticipantResults, SCALE_COPY, optionName } from "./Participant";
import { canvasKinds } from "../canvas";
import { editorKinds } from "../editor";
import { joinKinds } from "../join";
import type { CardEnv } from "../types";

const def = (over: Partial<ScaleDef> = {}): ScaleDef =>
  ScaleDef.parse({
    kind: "scale", title: "How was it?",
    statements: [{ id: "a", text: "Pace" }, { id: "b", text: "Content" }],
    ...SCALE_PRESETS.agree, ...over,
  });
const results = (d: ScaleDef, rs: Array<Record<string, number>>): ScaleResults =>
  aggregateScale(d, rs.map((ratings, i) => ({ key: `p${i}`, env: { rev: 0, at: 1, data: { ratings } } })));

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
  mounted.splice(0).forEach((m) => m.unmount());
  setActiveTheme(classic);
});
const mount = (el: Parameters<typeof render>[0]) => {
  const m = render(el);
  mounted.push(m);
  return m;
};

it("registers in all three UI registries", () => {
  expect(canvasKinds.get("scale")).toBe(scaleCard);
  expect(editorKinds.get("scale")?.Editor).toBe(ScaleEditor);
  expect(joinKinds.get("scale")?.Participant).toBe(ScaleParticipant);
});

// ---------------- card ----------------

const box = { x: 0, y: 0, w: 440, h: 200 };

describe("scaleCardLayout", () => {
  it("bars per statement x steps; tallest is the max count; zero bars flat; non-zero >= 2", () => {
    const d = def();
    const r = results(d, [{ a: 4 }, { a: 4 }, { a: 2 }, ...Array.from({ length: 40 }, () => ({ a: 4 })), { a: 1, b: 5 }]);
    const l = scaleCardLayout(d, r, box);
    expect(l.bars).toHaveLength(2 * 5);
    const row0 = l.bars.slice(0, 5);
    expect(Math.max(...row0.map((b) => b.h))).toBe(row0[3]!.h);
    expect(row0[4]!.h).toBe(0);
    expect(row0[0]!.h).toBeGreaterThanOrEqual(2); // 1 of 42
    expect(row0[0]!.color).toBe(PALETTE[SCALE_COLORS[0]].solid);
    expect(l.bars[5]!.color).toBe(PALETTE[SCALE_COLORS[1]].solid);
  });

  it("marker at the first bar for avg 1, last for avg = steps, middle in between", () => {
    const d = def({ statements: [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }] });
    const l = scaleCardLayout(d, results(d, [{ a: 1, b: 5, c: 3 }]), box);
    const centers = l.bars.slice(0, 5).map((b) => b.x + b.w / 2);
    expect(l.markers.map((m) => Math.round(m.x))).toEqual([centers[0]!, centers[4]!, centers[2]!].map(Math.round));
  });

  it("no marker or average text when n = 0; null results draw empty rows", () => {
    const d = def();
    const l = scaleCardLayout(d, results(d, [{ a: 3 }]), box);
    expect(l.markers).toHaveLength(1);
    expect(l.texts.filter((t) => t.text.startsWith("avg"))).toHaveLength(1);
    const empty = scaleCardLayout(d, null, box);
    expect(empty.markers).toHaveLength(0);
    expect(empty.bars.every((b) => b.h === 0)).toBe(true);
    expect(empty.texts.map((t) => t.text)).toEqual(expect.arrayContaining(["Pace", "Content", "1", "5", "Strongly disagree", "Strongly agree"]));
  });

  it("stays inside a small box with 6 statements and 10 steps", () => {
    const d = def({ statements: Array.from({ length: MAX_SCALE_STATEMENTS }, (_, i) => ({ id: `s${i}`, text: `Statement ${i} with a long text that must be cut` })), ...SCALE_PRESETS.ten });
    const small = { x: 10, y: 10, w: 240, h: 300 };
    const l = scaleCardLayout(d, results(d, [{ s0: 10, s5: 1 }]), small);
    for (const b of l.bars) {
      expect(b.x).toBeGreaterThanOrEqual(small.x - 0.01);
      expect(b.x + b.w).toBeLessThanOrEqual(small.x + small.w + 0.01);
      expect(b.y).toBeGreaterThanOrEqual(small.y);
      expect(b.y + b.h).toBeLessThanOrEqual(small.y + small.h);
    }
    for (const t of l.texts) expect(t.y).toBeLessThanOrEqual(small.y + small.h);
  });

  it("a box shorter than one row plus the axis: one row, no axis overlapping it", () => {
    const d = def();
    const tiny = { x: 0, y: 0, w: 240, h: 50 };
    const l = scaleCardLayout(d, results(d, [{ a: 3 }]), tiny);
    expect(l.baselines).toHaveLength(1);
    expect(l.texts.every((t) => t.text !== "1")).toBe(true); // no axis ticks
    for (const b of l.bars) expect(b.y + b.h).toBeLessThanOrEqual(tiny.h);
    const none = scaleCardLayout(d, null, { ...tiny, h: 20 });
    expect(none.bars).toHaveLength(0);
    expect(none.texts).toHaveLength(0);
  });

  it("faces ticks use the face glyphs; stars only label the ends", () => {
    const faces = scaleCardLayout(def({ ...SCALE_PRESETS.faces }), null, box);
    expect(faces.texts.map((t) => t.text)).toContain("😐");
    const stars = scaleCardLayout(def({ ...SCALE_PRESETS.stars }), null, box);
    expect(stars.texts.map((t) => t.text).filter((t) => t.includes("★"))).toEqual(["1★", "5★"]);
  });

  it("single rating: no statement line, big average", () => {
    const d = def({ statements: [{ id: "x", text: "" }] });
    const l = scaleCardLayout(d, results(d, [{ x: 4 }, { x: 5 }]), box);
    expect(l.texts.find((t) => t.text === "4.5")?.bold).toBe(true);
  });
});

function stubCtx() {
  const styles: unknown[] = [];
  const texts: string[] = [];
  const radii: unknown[] = [];
  const state: Record<string, unknown> = { fillStyle: "", strokeStyle: "" };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    fillText: (t) => texts.push(String(t)),
    fill: () => styles.push(state.fillStyle),
    fillRect: () => styles.push(state.fillStyle),
    roundRect: (...a) => radii.push(a[4]),
    stroke: () => styles.push(state.strokeStyle),
    measureText: () => ({ width: 10 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, styles, texts, radii };
}

describe("card height", () => {
  const withStatements = (n: number) => def({ statements: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, text: `Statement ${i + 1}` })) });
  const rowsShown = (d: ScaleDef, h: number) => {
    const body = layoutActivity({ x: 0, y: 0, w: 480, h }, d.title).body;
    const r = results(d, [Object.fromEntries(d.statements.map((s) => [s.id, 3]))]);
    return scaleCardLayout(d, r, body).baselines.length;
  };

  it("grows with the statement count (104 + 72 per statement + 48)", () => {
    expect(scaleEditor.minHeight!(withStatements(1))).toBe(224);
    expect(scaleEditor.minHeight!(withStatements(2))).toBe(296);
    expect(scaleEditor.minHeight!(withStatements(5))).toBe(512);
    expect(scaleEditor.minHeight!(withStatements(MAX_SCALE_STATEMENTS))).toBe(584);
  });

  it("at that height every statement row and the axis fit", () => {
    for (let n = 1; n <= MAX_SCALE_STATEMENTS; n++) {
      const d = withStatements(n);
      const h = scaleEditor.minHeight!(d);
      const body = layoutActivity({ x: 0, y: 0, w: 480, h }, d.title).body;
      const l = scaleCardLayout(d, null, body);
      expect(l.baselines).toHaveLength(n);
      expect(l.texts.some((t) => t.text === d.maxLabel)).toBe(true);
    }
    // The old fixed 360 px card dropped the sixth statement.
    expect(rowsShown(withStatements(MAX_SCALE_STATEMENTS), 360)).toBe(MAX_SCALE_STATEMENTS - 1);
  });
});

const env = (): CardEnv => ({ ...box, zoom: 1, ink: "INK", accent: "ACCENT", muted: "MUTED", font: (px) => `${px}px sans` });

describe("scaleCard", () => {
  it("every theme and style: theme tokens only", () => {
    for (const t of THEMES) {
      setActiveTheme(t);
      const allowed = new Set<unknown>(["INK", "MUTED", "", ACTIVE_THEME.ui.panel, ...SCALE_COLORS.map((c) => PALETTE[c].solid)]);
      for (const preset of Object.values(SCALE_PRESETS)) {
        const d = def({ ...preset });
        for (const r of [null, results(d, [{ a: 1, b: 2 }, { a: 3 }])]) {
          const c = stubCtx();
          scaleCard.drawCard(c.ctx, d, r, env());
          for (const s of c.styles) expect(allowed.has(s), `${t.id}: ${String(s)}`).toBe(true);
        }
      }
    }
  });

  it("bars are rounded on canvas like the SVG export (rx 2)", () => {
    const d = def();
    const r = results(d, [{ a: 1, b: 2 }, { a: 3 }]);
    const c = stubCtx();
    scaleCard.drawCard(c.ctx, d, r, env());
    const bars = (scaleCard.cardSvg(d, r, env()).match(/rx="2"/g) ?? []).length;
    expect(bars).toBeGreaterThan(0);
    expect(c.radii).toHaveLength(bars);
    for (const rad of c.radii) expect(rad).toBeGreaterThan(0);
  });

  it("SVG escapes statement text", () => {
    const d = def({ statements: [{ id: "a", text: "<b>x</b>" }, { id: "b", text: "B & C" }] });
    const svg = scaleCard.cardSvg(d, results(d, [{ a: 2 }]), env());
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).toContain("B &amp; C");
  });

  it("summary", () => {
    const d = def();
    expect(scaleCard.summary(d, null)).toBe("No answers yet");
    expect(scaleCard.summary(d, results(d, [{ a: 4 }, { a: 2, b: 5 }]))).toBe("Pace: avg 3, Content: avg 5");
  });
});

// ---------------- join ----------------

function Controlled({ d, initial = null, onValue }: { d: ScaleDef; initial?: ScaleResponse | null; onValue?(v: ScaleResponse | null): void }) {
  const [v, setV] = useState<ScaleResponse | null>(initial);
  return (
    <ScaleParticipant
      def={d}
      value={v}
      disabled={false}
      onChange={(next) => {
        setV(next);
        onValue?.(next);
      }}
    />
  );
}

const radios = (root: ParentNode) => [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")];
const choose = (el: HTMLInputElement) => click(el);

describe("ScaleParticipant", () => {
  it("one fieldset per statement, steps radios each, end labels, accessible names", () => {
    const { host } = mount(<Controlled d={def()} />);
    expect(host.querySelectorAll("fieldset")).toHaveLength(2);
    expect([...host.querySelectorAll("legend")].map((l) => l.textContent)).toEqual(["Pace", "Content"]);
    expect(radios(host)).toHaveLength(10);
    expect(radios(host)[0]!.getAttribute("aria-label")).toBe("1 of 5, Strongly disagree");
    expect(radios(host)[2]!.getAttribute("aria-label")).toBe("3 of 5");
    expect(host.textContent).toContain("Strongly agree");
    expect(optionName(def({ ...SCALE_PRESETS.stars }), 3)).toBe("3 stars of 5");
    expect(optionName(def({ ...SCALE_PRESETS.stars, minLabel: "Poor" }), 1)).toBe("1 star of 5, Poor");
    expect(optionName(def({ ...SCALE_PRESETS.faces }), 3)).toBe("Neutral, 3 of 5");
  });

  it("nothing rated: value null and the hint; rating one reports only it", () => {
    const seen: Array<ScaleResponse | null> = [];
    const { host } = mount(<Controlled d={def()} onValue={(v) => seen.push(v)} />);
    expect(host.textContent).toContain(SCALE_COPY.needOne);
    choose(radios(host)[3]!);
    expect(seen.at(-1)).toEqual({ ratings: { a: 4 } });
    expect(host.textContent).toContain("1 of 2 rated");
    expect(host.textContent).not.toContain(SCALE_COPY.needOne);
  });

  it("Clear removes a rating and updates progress", () => {
    const seen: Array<ScaleResponse | null> = [];
    const { host } = mount(<Controlled d={def()} onValue={(v) => seen.push(v)} />);
    choose(radios(host)[1]!);
    choose(radios(host)[7]!);
    expect(seen.at(-1)).toEqual({ ratings: { a: 2, b: 3 } });
    click(host.querySelector(".ob-scale-clear"));
    expect(seen.at(-1)).toEqual({ ratings: { b: 3 } });
    expect(host.textContent).toContain("1 of 2 rated");
    click(host.querySelector(".ob-scale-clear"));
    expect(seen.at(-1)).toBeNull();
  });

  it("restores a sent answer (Change answer)", () => {
    const { host } = mount(<Controlled d={def()} initial={{ ratings: { b: 5 } }} />);
    expect(radios(host)[9]!.checked).toBe(true);
    expect(radios(host).filter((r) => r.checked)).toHaveLength(1);
  });

  it("def update removing a rated statement drops it and shows the notice", () => {
    const seen: Array<ScaleResponse | null> = [];
    const m = mount(<Controlled d={def()} initial={{ ratings: { a: 2, b: 4 } }} onValue={(v) => seen.push(v)} />);
    expect(m.host.textContent).not.toContain(SCALE_COPY.updated);
    m.rerender(<Controlled d={def({ statements: [{ id: "a", text: "Pace" }] })} initial={{ ratings: { a: 2, b: 4 } }} onValue={(v) => seen.push(v)} />);
    expect(seen.at(-1)).toEqual({ ratings: { a: 2 } });
    expect(m.host.textContent).toContain(SCALE_COPY.updated);
    choose(radios(m.host)[0]!);
    expect(m.host.textContent).not.toContain(SCALE_COPY.updated);
  });

  it("single rating: legend visually hidden, tap-to-rate help", () => {
    const { host } = mount(<Controlled d={def({ statements: [{ id: "x", text: "" }] })} />);
    expect(host.querySelector("legend")!.className).toContain("ob-sr-only");
    expect(host.querySelector("legend")!.textContent).toBe("How was it?");
    expect(host.textContent).toContain(SCALE_COPY.helpSingle);
  });

  it("results: average line per statement, bars hidden from AT", () => {
    const d = def();
    const { host } = mount(<ScaleParticipantResults def={d} results={results(d, [{ a: 4 }, { a: 3 }])} />);
    expect(host.textContent).toContain("Average 3.5 · 2 answers");
    expect(host.textContent).toContain("No answers yet");
    expect(host.querySelector(".ob-scale-bars")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("no innerHTML in the scale components", () => {
    for (const f of ["Participant.tsx", "Editor.tsx", "card.ts"]) {
      const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), f), "utf8");
      expect(src).not.toMatch(/innerHTML|dangerouslySetInnerHTML/);
    }
  });
});

// ---------------- editor ----------------

function EditorHarness({ initial, locked, onDef }: { initial: ScaleDef; locked?: boolean; onDef(d: ScaleDef): void }) {
  const [d, setD] = useState(initial);
  return (
    <ScaleEditor
      def={d}
      locked={locked}
      onChange={(next) => {
        setD(next);
        onDef(next);
      }}
    />
  );
}

describe("ScaleEditor", () => {
  const setup = (initial = def(), locked?: boolean) => {
    const defs: ScaleDef[] = [];
    const m = mount(<EditorHarness initial={initial} locked={locked} onDef={(d) => defs.push(d)} />);
    const last = () => defs.at(-1)!;
    return { host: m.host, defs, last };
  };

  it("adds up to 6 statements, then the button is disabled", () => {
    const { host, last, defs } = setup();
    const add = byText(host, "Add statement")!;
    for (let i = 0; i < 6; i++) click(add);
    expect(last().statements).toHaveLength(6);
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain(SCALE_EDITOR_COPY.maxStatements);
    for (const d of defs) expect(ScaleDef.safeParse(d).success).toBe(true);
  });

  it("remove and move keep ids", () => {
    const { host, last } = setup();
    click(host.querySelector('[aria-label="Move statement 1 down"]'));
    expect(last().statements.map((s) => s.id)).toEqual(["b", "a"]);
    click(host.querySelector('[aria-label="Remove statement 1"]'));
    expect(last().statements).toEqual([{ id: "a", text: "Pace" }]);
    expect((host.querySelector('[aria-label="Remove statement 1"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it("removing a row keeps focus in the list", () => {
    const { host } = setup(def({ statements: [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }] }));
    const btn = host.querySelector<HTMLButtonElement>('[aria-label="Remove statement 3"]')!;
    act(() => btn.focus());
    click(btn);
    expect(document.activeElement).toBe(host.querySelector('[aria-label="Statement 2"]'));
  });

  it("preset sets steps, style, labels; editing a label shows Custom", () => {
    const { host, last } = setup();
    const select = host.querySelector<HTMLSelectElement>("select")!;
    act(() => {
      select.value = "ten";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(last()).toMatchObject({ steps: 10, style: "numbers", minLabel: "Low", maxLabel: "High" });
    type(host.querySelector('input[id$="-min"]'), "Bad");
    expect(last().minLabel).toBe("Bad");
    expect(select.value).toBe("custom");
  });

  it("faces clamps steps to 5; the stepper clamps 2 to 10", () => {
    const { host, last } = setup(def({ ...SCALE_PRESETS.ten }));
    click(byText(host, "Faces"));
    expect(last()).toMatchObject({ style: "faces", steps: 5 });
    expect((host.querySelector('[aria-label="More steps"]') as HTMLButtonElement).disabled).toBe(true);
    click(byText(host, "Numbers"));
    const less = host.querySelector('[aria-label="Fewer steps"]') as HTMLButtonElement;
    for (let i = 0; i < 10; i++) if (!less.disabled) click(less);
    expect(last().steps).toBe(2);
    expect(less.disabled).toBe(true);
  });

  it("an emptied statement is not written, and is dropped on blur", () => {
    const { host, last, defs } = setup();
    const input = host.querySelector<HTMLInputElement>('[aria-label="Statement 2"]')!;
    act(() => input.focus());
    const n = defs.length;
    type(input, "   ");
    expect(defs.length).toBe(n);
    act(() => input.blur());
    expect(last().statements).toEqual([{ id: "a", text: "Pace" }]);
  });

  it("a sole statement may be emptied (single rating)", () => {
    const { host, last } = setup(def({ statements: [{ id: "a", text: "Pace" }] }));
    type(host.querySelector('[aria-label="Statement 1"]'), "");
    expect(last().statements).toEqual([{ id: "a", text: "" }]);
  });

  it("locked (has answers): structural controls disabled with the hint; text edits still apply", () => {
    const { host, last } = setup(def(), true);
    expect(host.textContent).toContain(SCALE_EDITOR_COPY.locked);
    expect((byText(host, "Add statement") as HTMLButtonElement).disabled).toBe(true);
    expect((host.querySelector('[aria-label="Remove statement 1"]') as HTMLButtonElement).disabled).toBe(true);
    expect((host.querySelector("select") as HTMLSelectElement).disabled).toBe(true);
    expect((byText(host, "Stars") as HTMLButtonElement).disabled).toBe(true);
    type(host.querySelector('[aria-label="Statement 1"]'), "Speed");
    expect(last().statements[0]).toEqual({ id: "a", text: "Speed" });
  });
});
