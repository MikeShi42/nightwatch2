import type { ChatEntry, HeldAction } from '@nightwatch/shared';
import { expect, test } from 'vitest';
import { repeatsPage, withResults } from '../src/renderer/results.ts';

const entry = (kind: 'user' | 'agent', id: string) =>
  ({ kind, id, text: id, at: 1, streaming: false }) as ChatEntry;
const list: ChatEntry = { kind: 'list', id: 'list-1', listId: '1', at: 1 };
const item = (id: string, chat: string, after?: string) =>
  ({
    id,
    createdAt: 2,
    ...(after ? { after: { [chat]: after } } : {}),
  }) as HeldAction;
const order = (...found: Parameters<typeof withResults>) => {
  const { shown, rest } = withResults(...found);
  return {
    shown: shown.map(each =>
      each.kind === 'results' ? each.items.map(({ id }) => id) : each.id,
    ),
    rest: rest.map(({ id }) => id),
  };
};

test('results stay where they came, after that turn', () => {
  const entries = [
    list,
    entry('user', 'run it'),
    entry('agent', 'started'),
    entry('user', 'thanks'),
    entry('agent', 'sure'),
  ];
  const held = [
    item('from the list', 'main', 'list-1'),
    item('unknown', 'main'),
    item('first', 'main', 'run it'),
    item('second', 'main', 'sure'),
  ];
  expect(order('main', entries, held, '1')).toEqual({
    shown: [
      ...['list-1', 'run it', 'started', ['first']],
      ...['thanks', 'sure', ['second']],
    ],
    rest: ['from the list', 'unknown'],
  });
});

test('a new list takes in what came before it', () => {
  const entries = [entry('user', 'run it'), list, entry('agent', 'more')];
  expect(
    order(
      'main',
      entries,
      [item('a', 'main', 'run it'), item('b', 'main', 'more')],
      '1',
    ),
  ).toEqual({ shown: ['run it', 'list-1', 'more'], rest: ['a', 'b'] });
});

test('in an agent’s own chat nobody has to speak first', () => {
  expect(
    order(
      'inbox',
      [entry('agent', 'found it'), entry('user', 'ok'), entry('agent', 'yes')],
      [item('a', 'inbox', 'found it')],
    ).shown,
  ).toEqual(['found it', ['a'], 'ok', 'yes']);
});

test('one report is not listed under itself, but several things are', () => {
  const page = (pageId: string) =>
    ({ id: pageId, component: 'page', pageId }) as HeldAction;
  const update = { id: 'rent', component: 'update' } as HeldAction;
  const chat: ChatEntry[] = [
    { kind: 'page', id: 'page-december', pageId: 'december', at: 1 },
  ];
  expect(repeatsPage([page('december')], chat)).toBe(true);
  expect(repeatsPage([page('december'), update], chat)).toBe(false);
  expect(repeatsPage([page('gone')], chat)).toBe(false);
  expect(repeatsPage([update], chat)).toBe(false);
  expect(repeatsPage([], chat)).toBe(false);
});
