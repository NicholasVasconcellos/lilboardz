/**
 * Which optional lessons can show (plan 11 §3.6, §6.2).
 *
 * Feature inventory at build time (r3-features, plan 11 step 6.0). Each gate imports a real
 * symbol of its feature, so removing the feature breaks typecheck instead of leaving a dead lesson.
 *   multiSelect     (02) landed: POINTER_MODS.toggleSelect, Editor.pick
 *   connectSelected (03) landed: commands.connectShapes, keymap arrange.connect (L)
 *   themeHover      (04) landed: schema themeNodeLayer, theme `hover` token
 *   autoAlign       (05) landed: commands.tidy / autoLayout, keys arrange.tidy / arrange.layout.right
 *   webEmbed        (06) landed: schema parseEmbedUrl, Editor.insertEmbed (06 became web embeds, not GIF links)
 *   flowPlay        (07) landed: Editor.playFlow / stopFlow, schema flowOrder, keymap flow.play, contextbar data-tour="flow-play"
 *   fastBuild       (08) landed: schema placeNext, Editor.buildNext, keymap build.next.right
 *   textCommands    (09) landed: textCommands.runCommandLine, keymap create.command
 *   arrowAddShape   (10) landed: Editor.arrowAddShape, contextbar data-tour="arrow-add", keymap build.arrowAddShape
 * Plan 01 landed: keymap registry, Help placement in the main menu, ShortcutsPanel.
 */
import { LESSONS, POINTER_MODS, flowOrder, parseEmbedUrl, placeNext, themeNodeLayer, type ActionId, type LessonText, type TutorialFeature } from "@open-board/schema";
import { autoLayout, connectShapes, tidy } from "../engine/commands";
import { Editor } from "../engine/editor";
import { kbd } from "../engine/keymap";
import { runCommandLine } from "../engine/textCommands";

export interface FeatureEnv {
  /** A physical keyboard is likely (fine pointer, or no touch). */
  keyboard: boolean;
  /** The main pointer can hover. */
  hover: boolean;
  online: boolean;
  /** The action has a key on this device (custom shortcuts can remove one). */
  hasAction(id: ActionId): boolean;
}

function mq(q: string): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia(q).matches;
  } catch {
    return false;
  }
}

export function readEnv(): FeatureEnv {
  const touch = typeof window !== "undefined" && "ontouchstart" in window;
  return {
    keyboard: mq("(any-pointer: fine)") || !touch,
    hover: mq("(hover: hover)") || !touch,
    online: typeof navigator === "undefined" || navigator.onLine !== false,
    hasAction: (id) => kbd(id) !== undefined,
  };
}

const has = (f: unknown) => typeof f === "function";

export const FEATURES: Record<TutorialFeature, (env: FeatureEnv) => boolean> = {
  multiSelect: () => POINTER_MODS.toggleSelect === "toggle" && has(Editor.prototype.pick),
  connectSelected: () => has(connectShapes),
  themeHover: (env) => has(themeNodeLayer) && env.hover,
  autoAlign: (env) => has(tidy) && has(autoLayout) && env.keyboard && env.hasAction("arrange.tidy") && env.hasAction("arrange.layout.right"),
  webEmbed: () => has(parseEmbedUrl) && has(Editor.prototype.insertEmbed),
  fastBuild: (env) => has(placeNext) && has(Editor.prototype.buildNext) && env.keyboard && env.hasAction("build.next.right") && env.hasAction("build.branch.down"),
  textCommands: (env) => has(runCommandLine) && env.keyboard && env.hasAction("create.command"),
  arrowAddShape: () => has(Editor.prototype.arrowAddShape),
  flowPlay: () => has(flowOrder) && has(Editor.prototype.playFlow) && has(Editor.prototype.stopFlow),
};

/** Lessons this device can take: every core lesson plus optional ones whose feature is on. */
export function visibleLessons(env: FeatureEnv): LessonText[] {
  return LESSONS.filter((l) => !l.requires || FEATURES[l.requires](env));
}
