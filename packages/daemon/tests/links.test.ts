import type { Block, ChatEntry } from '@nightwatch/shared';
import { expect, test } from 'vitest';
import { linksIn, withLinks } from '../src/links.ts';

test('links are found as they are drawn, and nothing else is', () => {
  expect(
    linksIn(`See [**Fares** [1]](https://a.example/x_(y)?z=1 "Now"), https://www.b.example/c.
![Map](https://img.example/a.png) \`https://code.example\` [Run](javascript:alert(1))
\`\`\`
https://fence.example
\`\`\`
<https://d.example/>`),
  ).toEqual([
    { label: 'Fares [1]', url: 'https://a.example/x_(y)?z=1' },
    { label: 'b.example/c', url: 'https://www.b.example/c' },
    { label: 'd.example/', url: 'https://d.example/' },
  ]);
});

const user = (id: string): ChatEntry => ({ kind: 'user', id, text: id, at: 1 });
const agent = (id: string, text: string): ChatEntry => ({
  kind: 'agent',
  id,
  text,
  at: 2,
  streaming: false,
});
const page: ChatEntry = { kind: 'page', id: 'page-p', pageId: 'p', at: 2 };
const blocks: Block[] = [
  '[A](https://a.example/)',
  { component: 'Stats', params: {} },
  '[B](https://b.example/)',
];

test('each turn ends with its own links, once each, and only when it is over', () => {
  const entries = [
    user('one'),
    page,
    agent('said', 'Again [here](https://a.example/), [C](https://c.example/).'),
    user('two [mine](https://mine.example/)'),
    agent('next', 'No links.'),
    user('three'),
    agent('last', '[D](https://d.example/)'),
  ];
  const found = (busy: boolean) =>
    withLinks(entries, () => blocks, busy).flatMap((entry, at) =>
      entry.kind === 'links'
        ? [[at, entry.id, entry.links.map(({ label }) => label).join()]]
        : [],
    );
  expect(found(false)).toEqual([
    [3, 'links-said', 'A,B,C'],
    [8, 'links-last', 'D'],
  ]);
  expect(found(true)).toEqual([[3, 'links-said', 'A,B,C']]);
});

test('links from a run belong to it, so they fold away with its update', () => {
  const entries: ChatEntry[] = [
    { kind: 'note', id: 'why', text: 'You started a run', at: 1, run: 'r' },
    { ...agent('said', 'https://a.example/'), run: 'r' },
  ];
  expect(withLinks(entries, () => [], false).at(-1)).toMatchObject({
    kind: 'links',
    run: 'r',
    at: 2,
  });
});
