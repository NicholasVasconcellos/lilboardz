import { describe, expect, it } from "vitest";
import { getBinding, type ActionId } from "./keymap";
import {
  LESSONS, LESSON_ID_RE, MAX_STEP_BODY, MAX_STEP_TITLE, TUTORIAL_FEATURES, getLessonText, lessonKeyLabels, tutorialPath,
} from "./tutorial";

describe("tutorial lessons", () => {
  it("lesson ids are unique and match LESSON_ID_RE", () => {
    const ids = LESSONS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(LESSON_ID_RE);
    expect(ids).not.toContain("menu");
  });

  it("step ids are unique within a lesson", () => {
    for (const l of LESSONS) {
      const ids = l.steps.map((s) => s.id);
      expect(new Set(ids).size, l.id).toBe(ids.length);
      expect(ids.length, l.id).toBeGreaterThan(0);
    }
  });

  it("titles are at most 40 chars and bodies at most 140", () => {
    for (const l of LESSONS) {
      for (const s of l.steps) {
        expect(s.title.length, `${l.id}/${s.id}`).toBeLessThanOrEqual(MAX_STEP_TITLE);
        expect(s.body.length, `${l.id}/${s.id}`).toBeLessThanOrEqual(MAX_STEP_BODY);
        if (s.bodyTouch) expect(s.bodyTouch.length).toBeLessThanOrEqual(MAX_STEP_BODY);
      }
    }
  });

  it("core lessons come first and have no requires", () => {
    const firstMore = LESSONS.findIndex((l) => l.group === "more");
    expect(firstMore).toBe(7);
    for (const l of LESSONS.slice(0, firstMore)) {
      expect(l.group).toBe("basics");
      expect(l.requires).toBeUndefined();
    }
    for (const l of LESSONS.slice(firstMore)) expect(l.group).toBe("more");
  });

  it("requires values are known TutorialFeature ids, one lesson each", () => {
    const req = LESSONS.flatMap((l) => (l.requires ? [l.requires] : []));
    for (const r of req) expect(TUTORIAL_FEATURES).toContain(r);
    expect(new Set(req).size).toBe(req.length);
    expect(LESSONS.filter((l) => l.group === "more").every((l) => l.requires)).toBe(true);
  });

  it("key actions are real keymap entries", () => {
    for (const l of LESSONS) for (const s of l.steps) for (const k of s.keys ?? []) {
      if (k.action) expect(() => getBinding(k.action as ActionId), k.action).not.toThrow();
      expect(!!(k.action || k.keys?.length || k.label), `${l.id}/${s.id}`).toBe(true);
    }
  });

  it("flow-play tells reduced-motion users steps show without animation", () => {
    const play = getLessonText("flow-play")!.steps.find((s) => s.id === "play")!;
    for (const body of [play.body, play.bodyTouch!]) expect(body).toMatch(/reduced motion.*without animation/i);
  });

  it("tutorialPath encodes the id", () => {
    expect(tutorialPath("move-around")).toBe("/app/?tour=move-around");
    expect(tutorialPath("a b&c")).toBe("/app/?tour=a%20b%26c");
  });

  it("formats key labels per platform", () => {
    const keys = getLessonText("frames-undo-help")!.steps.find((s) => s.id === "undo")!.keys;
    expect(lessonKeyLabels(keys, "other")).toEqual(["Ctrl+Z", "Ctrl+Shift+Z"]);
    expect(lessonKeyLabels(keys, "mac")).toEqual(["⌘Z", "⌘⇧Z"]);
    expect(lessonKeyLabels([{ label: "Space + drag" }, { keys: ["tab"] }], "other")).toEqual(["Space + drag", "Tab"]);
  });

  it("no lesson text contains the banned product word", () => {
    const text = JSON.stringify(LESSONS).toLowerCase();
    expect(text).not.toContain("m" + "iro");
  });
});
