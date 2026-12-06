/** Optional R3 lessons (plan 11 §3.6). Each is listed only when FEATURES[requires] is on (../features.ts). */
import * as cmd from "../../engine/commands";
import { embedRefFromText } from "../../engine/clipboard";
import { runCommandLine } from "../../engine/textCommands";
import { need, selectRefs, type LessonDef, type StepRunCtx } from "../kit";
import {
  addedMany, boundBetween, boundEnd, created, createdLinked, createdLinkedFrom, embedOpen, buildEnded, buildMode, flowPlaying, flowStopped, movedMany,
  pickedExactly, selected, selectedRef, selectedRefs, signal, themeChanged,
} from "../predicates";
import { emitTourSignal } from "../signals";
import { otherTheme } from "./core";

const ROW = ["a", "b", "c", "d", "e"];

export const MORE_DEFS: LessonDef[] = [
  {
    id: "multi-select",
    seed: (k) => ROW.forEach((r, i) => k.sticky(r, i * 240, 0, r.toUpperCase())),
    steps: {
      pick: {
        anchor: { kind: "shape", ref: ROW }, needs: ROW, done: pickedExactly(3), demo: "click",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          ctx.editor.pick([need(ctx, "b")], "add");
          ctx.editor.pick([need(ctx, "c")], "add");
        },
      },
      drop: {
        anchor: { kind: "selection" }, needs: ROW, done: pickedExactly(2), demo: "click",
        pre: (ctx) => ctx.editor.selection.size === 3,
        simulate: (ctx) => {
          const keep = [...ctx.editor.selection].slice(0, 2);
          ctx.editor.restoreSelection({ ids: keep, picked: keep });
        },
      },
    },
  },
  {
    id: "connect-selected",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "First" });
      k.geo("b", 420, 60, { text: "Second" });
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: ["a", "b"] }, needs: ["a", "b"], done: selectedRefs(["a", "b"]), demo: "click",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          ctx.editor.pick([need(ctx, "b")], "add");
        },
      },
      connect: {
        anchor: { kind: "selection" }, needs: ["a", "b"], done: boundBetween("a", "b"), demo: "keys",
        pre: (ctx) => ctx.editor.selection.size === 2,
        simulate: (ctx) => {
          if (ctx.editor.selection.size !== 2) {
            selectRefs(ctx, ["a"]);
            ctx.editor.pick([need(ctx, "b")], "add");
          }
          cmd.connectShapes(ctx.editor);
        },
      },
      order: { anchor: { kind: "shape", ref: "a" }, done: "ack", simulate: () => {} },
    },
  },
  {
    id: "themes-hover",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "Hover me" });
      k.geo("b", 300, 0, { text: "Me too" });
    },
    steps: {
      theme: {
        anchor: { kind: "ui", id: "theme-picker" }, done: themeChanged(), demo: "click",
        simulate: (ctx) => void ctx.editor.applyTheme(otherTheme(ctx)),
      },
      node: {
        anchor: { kind: "none" }, done: created("sticky", "geo"), demo: "click",
        simulate: ({ editor }) => {
          const c = editor.viewCenter();
          editor.createDefaultNode({ x: c.x, y: c.y + 260 });
        },
      },
      hover: { anchor: { kind: "shape", ref: "a" }, done: "ack", simulate: () => {} },
    },
  },
  {
    id: "tidy-layout",
    seed: (k) => {
      k.sticky("a", 0, 0, "Ask");
      k.sticky("b", 380, 140, "Draft");
      k.sticky("c", 90, 420, "Ship");
      k.sticky("d", 620, -120, "Note");
      k.sticky("e", 760, 380, "Idea");
      k.sticky("f", -320, 260, "Later");
      k.arrow("ab", "a", "b");
      k.arrow("bc", "b", "c");
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: ["a", "b", "c", "d", "e", "f"] }, done: selected(6), demo: "keys",
        simulate: ({ editor }) => editor.selectAll(),
      },
      tidy: {
        anchor: { kind: "selection" }, done: movedMany(3), demo: "keys", pre: (ctx) => ctx.editor.selection.size >= 6,
        simulate: ({ editor }) => {
          if (editor.selection.size < 6) editor.selectAll();
          cmd.tidy(editor);
        },
      },
      layout: {
        anchor: { kind: "selection" }, done: movedMany(2), demo: "keys",
        simulate: ({ editor }) => {
          editor.selectAll();
          cmd.autoLayout(editor, "right");
        },
      },
    },
  },
  {
    id: "embeds",
    steps: {
      paste: {
        anchor: { kind: "none" }, done: created("embed"), demo: "keys",
        simulate: ({ editor }) => {
          const ref = embedRefFromText("https://example.com/");
          if (ref) editor.insertEmbed(ref, editor.viewCenter());
        },
      },
      open: {
        anchor: { kind: "shape", ref: "$last" }, done: embedOpen(), demo: "keys",
        pre: (ctx) => !!ctx.ref("$last") && ctx.editor.store.getShape(ctx.ref("$last")!)?.type === "embed",
        simulate: (ctx) => {
          const id = need(ctx, "$last");
          ctx.editor.setSelection([id]);
          ctx.editor.activateEmbed(id);
        },
      },
    },
  },
  {
    id: "fast-build",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "Start" });
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: "a" }, needs: ["a"], done: selectedRef("a"), demo: "click",
        simulate: (ctx) => selectRefs(ctx, ["a"]),
      },
      next: {
        anchor: { kind: "shape", ref: "a" }, needs: ["a"], done: createdLinkedFrom("a"), demo: "keys",
        pre: (ctx) => ctx.editor.selection.size === 1,
        simulate: (ctx) => {
          if (!ctx.editor.build) selectRefs(ctx, ["a"]);
          ctx.editor.buildNext("right");
        },
      },
      repeat: {
        anchor: { kind: "shape", ref: "$last" }, fallbackAnchor: { kind: "none" }, done: createdLinked(1), demo: "keys",
        pre: (ctx) => !!ctx.editor.build,
        simulate: ({ editor }) => {
          editor.buildRepeat(false);
        },
      },
      branch: {
        anchor: { kind: "none" }, done: buildMode("fork"), demo: "keys",
        pre: (ctx) => !!ctx.editor.build,
        simulate: ({ editor }) => {
          editor.buildNext("bottom", { branch: true });
        },
      },
      end: {
        anchor: { kind: "none" }, done: buildEnded(), demo: "keys",
        simulate: ({ editor }) => {
          if (!editor.buildEscape()) editor.endBuild();
          editor.textEditor.stop();
        },
      },
    },
  },
  {
    id: "text-commands",
    steps: {
      open: {
        anchor: { kind: "none" }, done: signal("command-bar-open"), demo: "keys",
        simulate: (ctx) => (ctx.ui ? ctx.ui.openCommandBar() : emitTourSignal("command-bar-open")),
      },
      run: {
        anchor: { kind: "none" }, done: addedMany(2), demo: "keys",
        simulate: (ctx) => {
          ctx.ui?.closeCommandBar();
          runCommandLine(ctx.editor, "#swimlane Plan, Do", ctx.editor.viewCenter());
        },
      },
    },
  },
  {
    id: "arrow-add-shape",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "Step 1" });
      k.arrow("r", "a", { x: 420, y: 55 });
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: "r" }, needs: ["a", "r"], done: selectedRef("r"), demo: "click",
        simulate: (ctx) => selectRefs(ctx, ["r"]),
      },
      add: {
        anchor: { kind: "arrowAdd", ref: "r" }, fallbackAnchor: { kind: "ui", id: "arrow-add" }, needs: ["a", "r"],
        done: boundEnd("r"), demo: "click",
        pre: (ctx) => ctx.editor.selection.has(ctx.ref("r") ?? ""),
        simulate: (ctx) => {
          ctx.editor.arrowAddShape(need(ctx, "r"), "end");
        },
      },
    },
  },
  {
    id: "flow-play",
    seed: (k) => {
      const names = ["Start", "Plan", "Build", "Test", "Ship"];
      ROW.forEach((r, i) => k.geo(r, i * 320, 0, { text: names[i] }));
      ROW.slice(1).forEach((r, i) => k.arrow(`${ROW[i]}${r}`, ROW[i]!, r));
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: "a" }, needs: ["a"], done: selectedRef("a"), demo: "click",
        simulate: (ctx) => selectRefs(ctx, ["a"]),
      },
      play: {
        anchor: { kind: "ui", id: "flow-play" }, fallbackAnchor: { kind: "selection" }, needs: ["a"],
        done: flowPlaying(), demo: "keys",
        pre: (ctx) => ctx.editor.selection.size > 0,
        simulate: (ctx) => {
          ctx.editor.playFlow([need(ctx, "a")]);
        },
      },
      stop: {
        anchor: { kind: "none" }, done: flowStopped(), demo: "keys",
        pre: (ctx) => !!ctx.editor.playback,
        simulate: ({ editor }) => editor.stopFlow(),
      },
    },
  },
];
