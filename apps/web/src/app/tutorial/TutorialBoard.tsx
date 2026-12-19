/**
 * The practice board (plan 11 §3.2, §6.13). Lazy-loaded at `/app/?tour=<id|menu>`.
 *
 * A non-persisted store: no IndexedDB, no peers, no library entry, no comments, no session,
 * no recorder. Built-in theme and styles. Each lesson run starts from a fresh store.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TUTORIAL_MENU } from "@open-board/schema";
import { APP_NAME } from "../../config";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { motionOff } from "../prefs/motion";
import { StyleBar } from "../ui/StyleBar";
import { ContextBar } from "../ui/contextbar/ContextBar";
import { Toolbar } from "../ui/Toolbar";
import { ShapesPanel, toggleShapesPanel } from "../ui/ShapesPanel";
import { ContextMenu, type ContextActions } from "../ui/ContextMenu";
import { ThemePicker } from "../ui/ThemePicker";
import { ShortcutsPanel, useShortcutsPanel } from "../ui/Shortcuts";
import { CLOSE_COMMAND_BAR, CommandBarHost, OPEN_COMMAND_BAR } from "../ui/commandbar/CommandBarHost";
import { Toast } from "../ui/Toast";
import { usePrefs, ZoomBar } from "../ui/TopBar";
import { useAction } from "../ui/useEditor";
import { useCoachFocusKey } from "../ui/tutorialKeys";
import { markIntroSeen } from "../ui/IntroDialog";
import { Coach, type CoachHandle } from "./Coach";
import { LessonPicker } from "./LessonPicker";
import { readEnv, visibleLessons } from "./features";
import { getLesson, type TourUi } from "./lessons";
import { tutorialProgress, useTutorialProgress } from "./progress";
import { closeTour, openTour } from "./route";
import { seedLesson, TutorialRunner } from "./runner";
import { SANDBOX_LAYOUT } from "./sandbox";

export { SANDBOX_LAYOUT };

/** Store id of the practice board (never persisted, never synced). */
export const SANDBOX_ID = "tutorial";

function useTouchOnly(): boolean {
  return useMemo(() => {
    try {
      return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
    } catch {
      return false;
    }
  }, []);
}

export default function TutorialBoard({ tour }: { tour: string }) {
  const p = usePrefs();
  const stageRef = useRef<HTMLDivElement>(null);
  const coachRef = useRef<CoachHandle>(null);
  const env = useMemo(readEnv, []);
  const lessons = useMemo(() => visibleLessons(env), [env]);
  const progress = useTutorialProgress();
  const touch = useTouchOnly();
  // A lesson this device can't take (gated off) shows the picker instead.
  const lessonId = tour !== TUTORIAL_MENU && lessons.some((l) => l.id === tour) ? tour : null;
  const lesson = useMemo(() => (lessonId ? getLesson(lessonId) : null), [lessonId]);
  const [runKey, setRunKey] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [runner, setRunner] = useState<TutorialRunner | null>(null);
  const [cardOpen, setCardOpen] = useState(true);
  const [shortcuts, setShortcuts] = useShortcutsPanel(editor);
  const setShortcutsRef = useRef(setShortcuts);
  setShortcutsRef.current = setShortcuts;

  // A first visit straight to ?tour= found the tutorial already: no welcome intro after it.
  useEffect(() => {
    tutorialProgress.markSeen();
    markIntroSeen();
  }, []);

  useEffect(() => {
    let disposed = false;
    const store = new BoardStore(SANDBOX_ID, { persist: false });
    const seed = lesson ? seedLesson(store, lesson) : null;
    const ed = new Editor(store, stageRef.current!);
    ed.setTool("select");
    setEditor(ed);
    setCardOpen(true);
    const ui: TourUi = {
      showShortcuts: () => setShortcutsRef.current({}),
      openCommandBar: () => window.dispatchEvent(new Event(OPEN_COMMAND_BAR)),
      closeCommandBar: () => window.dispatchEvent(new Event(CLOSE_COMMAND_BAR)),
    };
    let r: TutorialRunner | null = null;
    // After the editor's own load-time zoom to fit, so it doesn't count as a step.
    void store.whenLoaded.then(() => {
      if (disposed || !lesson || !seed) return;
      if (!seed.records.length) ed.centerOn({ x: 0, y: 0 }, 1);
      r = new TutorialRunner(ed, lesson, seed, {
        successMs: motionOff() ? 0 : 700,
        ui,
        onFinish: (id) => tutorialProgress.markDone(id),
      });
      setRunner(r);
      if (import.meta.env.DEV) Object.assign(window, { __tour: r });
    });
    if (import.meta.env.DEV) Object.assign(window, { __editor: ed });
    return () => {
      disposed = true;
      r?.destroy();
      setRunner(null);
      setEditor(null);
      window.dispatchEvent(new Event(CLOSE_COMMAND_BAR));
      ed.destroy();
      store.destroy();
    };
  }, [lesson, runKey]);

  const contextActions = useMemo<ContextActions>(() => ({
    exportCsv: () => editor?.toast("Not available on the practice board."),
    // Templates live in this device's localStorage: the practice board neither reads nor writes them.
    templates: false,
  }), [editor]);

  useAction(editor, "view.shapesPanel", () => toggleShapesPanel());
  useAction(editor, "view.shortcuts", () => setShortcuts(shortcuts ? false : {}));
  useAction(editor, "file.save", () => {
    editor?.toast("The practice board isn't saved.");
  });
  useCoachFocusKey(editor, () => {
    if (!coachRef.current) return false;
    coachRef.current.focus();
  });

  const start = useCallback((id: string) => {
    if (id === lessonId) setRunKey((k) => k + 1);
    else openTour(id);
  }, [lessonId]);

  const next = useMemo(() => {
    if (!lessonId) return null;
    const i = lessons.findIndex((l) => l.id === lessonId);
    const after = [...lessons.slice(i + 1), ...lessons.slice(0, i)];
    return after.find((l) => !progress.done.includes(l.id)) ?? null;
  }, [lessons, lessonId, progress]);

  const rootClass = ["ob-root", "ob-tour", p.reducedMotion && "ob-reduce-motion", p.highContrast && "ob-high-contrast"].filter(Boolean).join(" ");
  const still = p.reducedMotion || motionOff();

  return (
    <div className={rootClass}>
      <div className="ob-stage" ref={stageRef} />
      {editor && (
        <>
          <div className="ob-island ob-topleft ob-tour-top">
            <span className="ob-brand" aria-hidden="true">{APP_NAME}</span>
            <span className="ob-tour-label">Practice board</span>
            <ThemePicker editor={editor} />
            <button className="ob-btn ob-text-btn" data-tour="lessons" onClick={() => openTour(TUTORIAL_MENU)}>Lessons</button>
            <button className="ob-btn ob-text-btn" data-tour="exit" onClick={closeTour}>Exit tutorial</button>
          </div>
          <ZoomBar editor={editor} />
          <StyleBar editor={editor} />
          {lessonId && runner && cardOpen && (
            <Coach
              ref={coachRef}
              editor={editor}
              runner={runner}
              keyboard={env.keyboard}
              touch={touch}
              still={still}
              nextTitle={next?.title ?? null}
              onExit={closeTour}
              onNext={() => next && start(next.id)}
              onMenu={() => openTour(TUTORIAL_MENU)}
              onPractice={() => setCardOpen(false)}
            />
          )}
          <ContextBar editor={editor} />
          <Toolbar editor={editor} layoutOverride={SANDBOX_LAYOUT} customizable={false} />
          <ShapesPanel editor={editor} />
          <ContextMenu editor={editor} actions={contextActions} />
          <Toast editor={editor} />
          {shortcuts && <ShortcutsPanel editor={editor} focusGroup={shortcuts.group} focusSeq={shortcuts.seq} customize={shortcuts.customize} onClose={() => setShortcuts(false)} />}
          <CommandBarHost editor={editor} persistRecent={false} />
          {!lessonId && (
            <LessonPicker lessons={lessons} progress={progress} onStart={start} onReset={() => tutorialProgress.reset()} onExit={closeTour} />
          )}
        </>
      )}
    </div>
  );
}
