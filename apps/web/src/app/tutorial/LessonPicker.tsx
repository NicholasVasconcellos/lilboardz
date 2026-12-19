/** Lesson list (`?tour=menu`, plan 11 §3.4). Non-modal panel on the empty practice board. */
import type { LessonText } from "@open-board/schema";
import { Icon } from "../ui/icons";
import type { TutorialProgress } from "./progress";

export interface LessonPickerProps {
  lessons: readonly LessonText[];
  progress: TutorialProgress;
  onStart(id: string): void;
  onReset(): void;
  onExit(): void;
}

function Rows({ list, progress, onStart }: { list: readonly LessonText[]; progress: TutorialProgress; onStart(id: string): void }) {
  return (
    <ul className="ob-tour-list">
      {list.map((l) => {
        const done = progress.done.includes(l.id);
        return (
          <li key={l.id}>
            <button className="ob-tour-row" onClick={() => onStart(l.id)} aria-label={`${done ? "Again" : "Start"}: ${l.title}${done ? " (done)" : ""}`}>
              <span className="ob-tour-check" aria-hidden="true">{done && <Icon name="check" size={14} />}</span>
              <span className="ob-tour-text">
                <span className="ob-tour-name">{l.title}</span>
                <span className="ob-tour-sum">{l.summary} About 1 min.</span>
              </span>
              <span className="ob-tour-go" aria-hidden="true">{done ? "Again" : "Start"}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function LessonPicker({ lessons, progress, onStart, onReset, onExit }: LessonPickerProps) {
  const basics = lessons.filter((l) => l.group === "basics");
  const more = lessons.filter((l) => l.group === "more");
  return (
    <div className="ob-island ob-tour-picker" role="dialog" aria-modal="false" aria-labelledby="ob-tour-title">
      <h2 id="ob-tour-title">Tutorial</h2>
      <p className="ob-tour-intro">Short lessons on a practice board. Nothing here is saved. Leave any time.</p>
      <div className="ob-tour-scroll">
        <h3>Basics</h3>
        <Rows list={basics} progress={progress} onStart={onStart} />
        {more.length > 0 && (
          <>
            <h3>More</h3>
            <Rows list={more} progress={progress} onStart={onStart} />
          </>
        )}
      </div>
      <div className="ob-tour-foot">
        <button className="ob-btn ob-text-btn" disabled={!progress.done.length} onClick={onReset}>Reset progress</button>
        <button className="ob-pill" onClick={onExit}>Exit tutorial</button>
      </div>
    </div>
  );
}
