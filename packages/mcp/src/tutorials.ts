/**
 * list_tutorials (plan 11 §8): the web app's guided tutorial lessons, in the app's own words.
 * Read-only and board-less: the tutorial runs on a practice board that is never saved,
 * so there is no BoardApi method or script typing for it.
 */
import { LESSONS, lessonKeyLabels, tutorialPath, type KeyPlatform } from '@open-board/schema';
import { BoardError } from './errors.js';

export interface TutorialStepInfo {
  title: string;
  body: string;
  keys: string[];
}
export interface TutorialInfo {
  id: string;
  title: string;
  summary: string;
  group: 'basics' | 'more';
  /** App path, relative to the site root: /app/?tour=<id>. */
  path: string;
  /** Optional lessons show only when the app has the feature and the device can use it. */
  optional: boolean;
  steps: TutorialStepInfo[];
}

export function listTutorials(opts: { lesson?: string; platform?: 'mac' | 'windows' | 'linux' } = {}): { lessons: TutorialInfo[] } {
  const p: KeyPlatform = opts.platform === 'mac' ? 'mac' : 'other';
  const list = opts.lesson === undefined ? LESSONS : LESSONS.filter((l) => l.id === opts.lesson);
  if (!list.length) throw new BoardError('not_found', `unknown lesson; ids: ${LESSONS.map((l) => l.id).join(', ')}`);
  return {
    lessons: list.map((l) => ({
      id: l.id,
      title: l.title,
      summary: l.summary,
      group: l.group,
      path: tutorialPath(l.id),
      optional: !!l.requires,
      steps: l.steps.map((s) => ({ title: s.title, body: s.body, keys: lessonKeyLabels(s.keys, p) })),
    })),
  };
}
