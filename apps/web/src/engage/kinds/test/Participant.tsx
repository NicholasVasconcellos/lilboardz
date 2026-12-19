/**
 * Participant UI for the no-op `test` kind (reference for kind authors).
 * Not registered in join.ts: tests register it (and dev builds, via devKinds).
 */
import type { TestDef, TestResponse, TestResults } from "@open-board/schema/engage/testkind";
import { TEST_OPTIONS } from "@open-board/schema/engage/testkind";
import type { KindJoinUI, ParticipantProps } from "../types";

const OPTIONS = Array.from({ length: TEST_OPTIONS }, (_, i) => `Option ${i + 1}`);

export function TestParticipant({ value, onChange, disabled }: ParticipantProps<TestDef, TestResponse>) {
  return (
    <div className="ob-join-options" role="group" aria-label="Options">
      {OPTIONS.map((label, i) => (
        <button
          key={label}
          type="button"
          className="ob-join-option"
          aria-pressed={value?.pick === i}
          disabled={disabled}
          onClick={() => onChange(value?.pick === i ? null : { pick: i })}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function TestParticipantResults({ results }: { def: TestDef; results: TestResults }) {
  return (
    <ul className="ob-join-results" aria-label="Results">
      {results.counts.map((n, i) => (
        <li key={i}>
          <span>{OPTIONS[i]}</span> <span className="ob-join-count">{n}</span>
        </li>
      ))}
    </ul>
  );
}

export const testJoin: KindJoinUI<TestDef, TestResponse, TestResults> = {
  kind: "test",
  Participant: TestParticipant,
  ParticipantResults: TestParticipantResults,
};

export default TestParticipant;
