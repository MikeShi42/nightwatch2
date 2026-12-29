import type { ChatEntry } from '@nightwatch/shared';
import { expect, test } from 'vitest';
import { timesIn } from '../src/renderer/times.ts';

const said = (id: string, time: string, run?: string): ChatEntry => ({
  kind: 'agent',
  id,
  text: id,
  at: new Date(time).getTime(),
  streaming: false,
  ...(run ? { run } : {}),
});

test('a time shows after a pause, on a new day, and at the end', () => {
  const times = timesIn(
    [
      said('a', '2026-12-28T09:00:00'),
      said('b', '2026-12-28T09:59:00'),
      said('c', '2026-12-28T11:00:00'),
      said('d', '2026-12-28T23:50:00'),
      said('e', '2026-12-29T00:05:00'),
      said('f', '2026-12-29T00:20:00'),
    ],
    [],
  );
  expect(times).toEqual({
    above: {
      a: 'Mon, Dec 28, 9:00 AM',
      c: '11:00 AM',
      d: '11:50 PM',
      e: 'Tue, Dec 29, 12:05 AM',
    },
    last: { id: 'f', text: 'Tue, Dec 29, 12:20 AM' },
  });
});

test('the same time isn’t said twice, and an unknown one not at all', () => {
  const only = said('a', '2026-12-28T09:00:00');
  const failure: ChatEntry = {
    kind: 'error',
    id: 'x',
    text: 'Stopped.',
    at: 0,
  };
  expect(timesIn([only, failure], [])).toEqual({
    above: { a: 'Mon, Dec 28, 9:00 AM' },
    last: null,
  });
});

test('updates shown as one get no times between them', () => {
  const updates = [
    { run: '1', title: '', at: 0 },
    { run: '2', title: '', at: 0 },
  ];
  const digest = { id: 'g', read: false, summary: null, summarizing: false };
  expect(
    timesIn(
      [
        said('a', '2026-12-27T22:00:00', '1'),
        said('b', '2026-12-28T22:00:00', '2'),
      ],
      [{ ...digest, updates }],
    ),
  ).toEqual({ above: {}, last: { id: 'g', text: 'Mon, Dec 28, 10:00 PM' } });
});
