/**
 * Result list for a multiple choice question (join page, participant panel, answer popovers).
 * A real <ol> so screen readers get the numbers; bars are decoration. Imports nothing from src/app.
 */
import { sharePercent } from "@open-board/schema/tally";
import "./choice.css";

export interface ChoiceBarsProps {
  options: string[];
  counts: number[];
  respondents: number;
  showAs: "count" | "percent";
  /** The viewer's own picks, marked "(you)". */
  mine?: readonly number[];
}

export const answersLabel = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);
export const answeredLabel = (n: number) => `${n} answered`;

export function ChoiceBars({ options, counts, respondents, showAs, mine }: ChoiceBarsProps) {
  const top = Math.max(1, ...counts.slice(0, options.length));
  return (
    <div className="ob-choice-results">
      <ol className="ob-choice-bars" aria-label="Results">
        {options.map((text, i) => {
          const n = counts[i] ?? 0;
          const pct = sharePercent(n, respondents);
          const own = mine?.includes(i) ?? false;
          return (
            // Readers often ignore aria-label on <li>; the spoken text is a visually hidden span.
            <li key={i} className="ob-choice-bar-row">
              <span className="ob-choice-sr">{`${text}${own ? " (you)" : ""}: ${answersLabel(n)}, ${pct}%`}</span>
              <span className="ob-choice-bar-head" aria-hidden="true">
                <span className="ob-choice-bar-text">
                  {text}
                  {own && <span className="ob-choice-you"> ✓ (you)</span>}
                </span>
                <span className="ob-choice-bar-value">{showAs === "percent" ? `${pct}%` : String(n)}</span>
              </span>
              <span className="ob-choice-track" aria-hidden="true">
                <span className="ob-choice-fill" style={{ width: `${(100 * n) / top}%` }} />
              </span>
            </li>
          );
        })}
      </ol>
      <p className="ob-choice-foot">{answeredLabel(respondents)}</p>
    </div>
  );
}
