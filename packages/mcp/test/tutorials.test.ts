import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { LESSONS } from '@open-board/schema';
import { listTutorials } from '../src/tutorials.js';
import { BoardStore } from '../src/board/store.js';

describe('list_tutorials', () => {
  it('returns every lesson with steps and a /app/?tour= path', () => {
    const { lessons } = listTutorials();
    expect(lessons.map((l) => l.id)).toEqual(LESSONS.map((l) => l.id));
    for (const l of lessons) {
      expect(l.path).toBe(`/app/?tour=${encodeURIComponent(l.id)}`);
      expect(l.steps.length).toBeGreaterThan(0);
      for (const s of l.steps) expect(s.keys.every((k) => typeof k === 'string' && k.length > 0)).toBe(true);
    }
    expect(lessons.filter((l) => l.group === 'basics').every((l) => !l.optional)).toBe(true);
    expect(lessons.filter((l) => l.group === 'more').every((l) => l.optional)).toBe(true);
  });

  it('renders keys in neutral form by default and Mac glyphs on request', () => {
    const group = (p?: 'mac') => listTutorials({ lesson: 'select-group', platform: p }).lessons[0]!.steps.find((s) => s.title === 'Group them')!.keys;
    expect(group()).toEqual(['Ctrl+G']);
    expect(group('mac')).toEqual(['⌘G']);
  });

  it('with a lesson id returns one lesson; unknown id is an error', () => {
    expect(listTutorials({ lesson: 'style' }).lessons.map((l) => l.id)).toEqual(['style']);
    expect(() => listTutorials({ lesson: 'nope' })).toThrow(/unknown lesson/);
  });

  it('needs no board and changes nothing', () => {
    const doc = new Y.Doc();
    const store = new BoardStore(doc);
    const before = Y.encodeStateAsUpdate(doc);
    listTutorials();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
    void store;
  });
});
