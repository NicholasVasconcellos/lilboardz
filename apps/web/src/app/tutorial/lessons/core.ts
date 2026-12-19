/** The seven core lessons (plan 11 §3.5). Text: packages/schema/src/tutorial.ts. */
import { THEMES } from "@open-board/schema";
import * as cmd from "../../engine/commands";
import { drawArrow, need, selectRefs, type LessonDef, type StepRunCtx } from "../kit";
import {
  any, boundBetween, created, createdLinkedFrom, grouped, moved, movedAll, panned, propChanged, redone, removedRef, resized,
  selected, selectedRef, seq, showsAll, signal, textEdited, themeChanged, toolIs, undone, ungrouped, zoomed,
} from "../predicates";
import { emitTourSignal } from "../signals";

const joinedAB = (ctx: StepRunCtx) => {
  const a = ctx.ref("a"), b = ctx.ref("b");
  return ctx.editor.store.bindings().some((x) => x.toId === a) && ctx.editor.store.bindings().some((x) => x.toId === b);
};
const allGrouped = (ctx: StepRunCtx) => {
  const ids = ["a", "b", "c"].map((r) => ctx.editor.store.getShape(ctx.ref(r) ?? ""));
  const g = ids[0] ? cmd.groupIdOf(ids[0]) : null;
  return !!g && ids.every((s) => cmd.groupIdOf(s) === g);
};

/** Another built-in theme than the board's current one. */
export function otherTheme(ctx: StepRunCtx): string {
  const cur = ctx.editor.getUi().themeId;
  return (THEMES.find((t) => t.id !== cur && t.hover) ?? THEMES.find((t) => t.id !== cur)!).id;
}

export const CORE_DEFS: LessonDef[] = [
  {
    id: "move-around",
    seed: (k) => {
      k.sticky("a", 0, 0, "Start here");
      k.sticky("b", 2000, 300, "Far right");
      k.sticky("c", -600, 1700, "Down below");
    },
    steps: {
      pan: {
        anchor: { kind: "tool", id: "hand" }, done: panned(80), demo: "drag",
        simulate: ({ editor }) => {
          const c = editor.camera;
          editor.setCamera({ x: c.x - 240 / c.z, y: c.y, z: c.z });
        },
      },
      zoom: {
        anchor: { kind: "ui", id: "zoombar" }, done: zoomed(1.15), demo: "keys",
        simulate: ({ editor }) => editor.zoomBy(1.5),
      },
      fit: {
        anchor: { kind: "ui", id: "zoom-fit" }, done: any(signal("zoom-fit"), showsAll()), demo: "click",
        simulate: ({ editor }) => {
          editor.zoomToFit();
          emitTourSignal("zoom-fit");
        },
      },
    },
  },
  {
    id: "place-shapes",
    steps: {
      "sticky-tool": {
        anchor: { kind: "tool", id: "sticky" }, done: toolIs("sticky"), demo: "click",
        simulate: ({ editor }) => editor.setTool("sticky"),
      },
      "sticky-place": {
        anchor: { kind: "none" }, done: created("sticky"), demo: "click",
        simulate: ({ editor }) => {
          const s = editor.createSticky(editor.viewCenter());
          editor.setTool("select");
          editor.setSelection([s.id]);
        },
      },
      type: {
        anchor: { kind: "shape", ref: "$last" }, done: textEdited(), demo: "keys",
        pre: (ctx) => !!ctx.ref("$last") && !!ctx.editor.store.getShape(ctx.ref("$last")!),
        simulate: (ctx) => {
          const id = need(ctx, "$last");
          const te = ctx.editor.textEditor;
          if (te.editingId !== id) te.start(id);
          const s = ctx.editor.store.getShape(id)!;
          const text = (s.props as { text?: string }).text?.trim() ? (s.props as { text: string }).text : "My first note";
          ctx.editor.store.update(id, { props: { text } });
          te.stop();
        },
      },
      "geo-tool": {
        anchor: { kind: "ui", id: "geo-subbar" }, fallbackAnchor: { kind: "tool", id: "geo" }, done: toolIs("geo"), demo: "click",
        simulate: ({ editor }) => editor.setTool("geo", editor.styles.geo),
      },
      "geo-place": {
        anchor: { kind: "none" }, done: created("geo"), demo: "drag",
        simulate: ({ editor }) => {
          const c = editor.viewCenter();
          editor.createGeo(editor.styles.geo, { x: c.x + 260, y: c.y });
        },
      },
    },
  },
  {
    id: "select-move-resize",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "Rectangle" });
      k.sticky("b", 320, -40);
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: "a" }, needs: ["a"], done: selectedRef("a"), demo: "click",
        simulate: (ctx) => selectRefs(ctx, ["a"]),
      },
      move: {
        anchor: { kind: "shape", ref: "a" }, needs: ["a"], done: moved("a"), demo: "drag",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          ctx.editor.nudge(0, 120);
        },
      },
      resize: {
        anchor: { kind: "handle", id: "se" }, fallbackAnchor: { kind: "shape", ref: "a" }, needs: ["a"], done: resized("a"), demo: "drag-handle",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          const s = ctx.editor.store.getShape(need(ctx, "a"))!;
          const p = s.props as { w: number; h: number };
          ctx.editor.store.update(s.id, { props: { w: p.w + 80, h: p.h + 40 } });
        },
      },
      delete: {
        anchor: { kind: "ui", id: "undo" }, needs: ["a"], done: seq(removedRef("a"), undone()), demo: "keys",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          ctx.editor.deleteSelection();
          ctx.editor.undo();
        },
      },
    },
  },
  {
    id: "connect-arrows",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "Idea" });
      k.geo("b", 480, 0, { text: "Plan" });
    },
    steps: {
      "arrow-tool": {
        anchor: { kind: "tool", id: "arrow" }, done: toolIs("arrow"), demo: "click",
        simulate: ({ editor }) => editor.setTool("arrow"),
      },
      draw: {
        anchor: { kind: "shape", ref: ["a", "b"] }, needs: ["a", "b"], done: boundBetween("a", "b"), demo: "drag",
        simulate: (ctx) => {
          drawArrow(ctx.editor, need(ctx, "a"), need(ctx, "b"));
          ctx.editor.setTool("select");
        },
      },
      stick: {
        anchor: { kind: "shape", ref: "b" }, needs: ["a", "b"], done: moved("b"), pre: joinedAB, demo: "drag",
        simulate: (ctx) => {
          selectRefs(ctx, ["b"]);
          ctx.editor.nudge(0, 120);
        },
      },
      quick: {
        anchor: { kind: "quickDot", ref: "b", dir: "right" }, fallbackAnchor: { kind: "shape", ref: "b" }, needs: ["b"],
        done: createdLinkedFrom("b"), demo: "click",
        simulate: (ctx) => {
          selectRefs(ctx, ["b"]);
          ctx.editor.quickCreate(need(ctx, "b"), "right");
        },
      },
    },
  },
  {
    id: "select-group",
    seed: (k) => {
      k.sticky("a", 0, 0, "One");
      k.sticky("b", 250, 40, "Two");
      k.sticky("c", 110, 270, "Three");
    },
    steps: {
      marquee: {
        anchor: { kind: "shape", ref: ["a", "b", "c"] }, needs: ["a", "b", "c"], done: selected(3), demo: "marquee",
        simulate: (ctx) => {
          ctx.editor.setTool("select");
          ctx.editor.setSelection(["a", "b", "c"].map((r) => need(ctx, r)));
        },
      },
      group: {
        anchor: { kind: "ui", id: "cb-group" }, fallbackAnchor: { kind: "selection" }, needs: ["a", "b", "c"], done: grouped(3),
        pre: (ctx) => ctx.editor.selection.size >= 3, demo: "keys",
        simulate: (ctx) => {
          ctx.editor.setSelection(["a", "b", "c"].map((r) => need(ctx, r)));
          cmd.group(ctx.editor);
        },
      },
      move: {
        anchor: { kind: "selection" }, fallbackAnchor: { kind: "shape", ref: ["a", "b", "c"] }, needs: ["a", "b", "c"],
        done: movedAll(["a", "b", "c"]), pre: allGrouped, demo: "drag",
        simulate: (ctx) => {
          ctx.editor.setSelection(cmd.expandGroups(ctx.editor, [need(ctx, "a")]));
          ctx.editor.nudge(160, 0);
        },
      },
      ungroup: {
        anchor: { kind: "ui", id: "cb-group" }, fallbackAnchor: { kind: "selection" }, needs: ["a", "b", "c"],
        done: ungrouped(["a", "b", "c"]), pre: allGrouped, demo: "keys",
        simulate: (ctx) => {
          ctx.editor.setSelection(["a", "b", "c"].map((r) => need(ctx, r)));
          cmd.ungroup(ctx.editor);
        },
      },
    },
  },
  {
    id: "style",
    seed: (k) => {
      k.geo("a", 0, 0, { text: "Idea", w: 200, h: 130 });
    },
    steps: {
      select: {
        anchor: { kind: "shape", ref: "a" }, needs: ["a"], done: selectedRef("a"), demo: "click",
        simulate: (ctx) => selectRefs(ctx, ["a"]),
      },
      color: {
        anchor: { kind: "ui", id: "contextbar" }, fallbackAnchor: { kind: "shape", ref: "a" }, needs: ["a"],
        done: propChanged("a", ["color", "fill"]), demo: "click",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          const s = ctx.editor.store.getShape(need(ctx, "a"))!;
          ctx.editor.setProps({ color: (s.props as { color: string }).color === "blue" ? "green" : "blue" });
        },
      },
      "turn-into": {
        anchor: { kind: "ui", id: "contextbar" }, fallbackAnchor: { kind: "shape", ref: "a" }, needs: ["a"],
        done: propChanged("a", ["geo"]), demo: "click",
        simulate: (ctx) => {
          selectRefs(ctx, ["a"]);
          const s = ctx.editor.store.getShape(need(ctx, "a"))!;
          ctx.editor.convertSelection((s.props as { geo?: string }).geo === "ellipse" ? "diamond" : "ellipse");
        },
      },
      theme: {
        anchor: { kind: "ui", id: "theme-picker" }, done: themeChanged(), demo: "click",
        simulate: (ctx) => void ctx.editor.applyTheme(otherTheme(ctx)),
      },
    },
  },
  {
    id: "frames-undo-help",
    seed: (k) => {
      k.sticky("a", 0, 0, "Goal");
      k.sticky("b", 260, 0, "Steps");
    },
    steps: {
      frame: {
        anchor: { kind: "tool", id: "frame" }, needs: ["a", "b"], done: created("frame"), demo: "drag",
        simulate: (ctx) => {
          selectRefs(ctx, ["a", "b"]);
          cmd.createFrame(ctx.editor);
        },
      },
      undo: {
        anchor: { kind: "ui", id: "undo" }, done: seq(undone(), redone()), demo: "keys",
        pre: (ctx) => ctx.editor.store.shapes().some((s) => s.type === "frame") && ctx.editor.store.canUndo(),
        simulate: ({ editor }) => {
          editor.undo();
          // Redo after the undo's UI update, as two separate presses would.
          queueMicrotask(() => editor.redo());
        },
      },
      shortcuts: {
        anchor: { kind: "none" }, done: signal("shortcuts-open"), demo: "keys",
        simulate: (ctx) => (ctx.ui ? ctx.ui.showShortcuts() : emitTourSignal("shortcuts-open")),
      },
      end: { anchor: { kind: "none" }, done: "ack", simulate: () => {} },
    },
  },
];
