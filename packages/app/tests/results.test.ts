import type { ChatEntry, HeldAction } from '@nightwatch/shared';
import { expect, test } from 'vitest';
import { withResults } from '../src/renderer/results.ts';

const entry = (kind: 'user' | 'agent', id: string) =>
  ({ kind, id, text: id, at: 1, streaming: false }) as ChatEntry;
const item = (id: string, after: string, more: Partial<HeldAction> = {}) =>
  ({
    id,
    createdAt: 2,
    status: 'pending',
    after: { inbox: after },
    ...more,
  }) as HeldAction;
const order = (entries: ChatEntry[], held: HeldAction[]) =>
  withResults('inbox', entries, held).map(each =>
    each.kind === 'results' || each.kind === 'cleared'
      ? { [each.kind]: each.items.map(({ id }) => id) }
      : each.id,
  );

test('items stay where they came, after that turn', () => {
  const entries = [
    entry('agent', 'overnight'),
    entry('user', 'run it'),
    entry('agent', 'started'),
    entry('user', 'thanks'),
    entry('agent', 'sure'),
  ];
  expect(
    order(entries, [
      item('old', 'overnight'),
      item('first', 'run it'),
      item('second', 'sure'),
      item('unknown', 'gone'),
    ]),
  ).toEqual([
    'overnight',
    { results: ['old'] },
    'run it',
    'started',
    { results: ['first'] },
    'thanks',
    'sure',
    { results: ['second'] },
  ]);
});

test('what was cleared is said where it was', () => {
  const cleared = { why: 'You replied', seen: true };
  expect(
    order(
      [entry('user', 'check')],
      [
        item('open', 'check'),
        item('done', 'check', { status: 'cleared', cleared }),
      ],
    ),
  ).toEqual(['check', { results: ['open'] }, { cleared: ['done'] }]);
});

test('a list keeps its name while its turn grows', () => {
  const held = [item('a', 'run it')];
  const idOf = (entries: ChatEntry[]) =>
    withResults('inbox', entries, held).find(({ kind }) => kind === 'results')
      ?.id;
  const start = [entry('user', 'run it')];
  expect(idOf([...start, entry('agent', 'done')])).toBe(idOf(start));
});
