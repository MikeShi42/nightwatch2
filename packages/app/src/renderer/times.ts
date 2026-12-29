import type { Digest } from '@nightwatch/shared';
import { createContext } from 'react';
import type { Shown } from './results.ts';

const HOUR = 3_600_000;

const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
const dayOf = (at: number) =>
  new Date(at).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
/** Never "today", which would be wrong in a window left open overnight. */
export const dayAndTime = (at: number) => `${dayOf(at)}, ${timeOf(at)}`;

export interface Times {
  /** What to say above an entry, by its id. */
  above: Record<string, string>;
  /** When the last message was sent, and the entry or updates it goes under. */
  last: { id: string; text: string } | null;
}

export const ShownTimes = createContext<Times>({ above: {}, last: null });

const startOf = (entry: Shown) =>
  entry.kind === 'work' ? entry.startedAt : entry.at;
const endOf = (entry: Shown) =>
  entry.kind === 'work' ? (entry.endedAt ?? entry.startedAt) : entry.at;

/** Times where the chat paused for an hour or a new day began, and at its end. */
export function timesIn(entries: Shown[], digests: Digest[]): Times {
  const above: Times['above'] = {};
  // Updates shown as one say themselves when they came.
  const grouped = new Map(
    digests
      .filter(({ updates }) => updates.length > 1)
      .flatMap(({ id, updates }) =>
        updates.map(({ run }) => [run, id] as const),
      ),
  );
  let before = 0;
  let said = '';
  let last: Times['last'] = null;
  for (const entry of entries) {
    const start = startOf(entry);
    if (!start) continue;
    // Main's list is drawn on its own, with the work that made it below.
    if (entry.kind === 'list') {
      if (last) last = { id: last.id, text: dayAndTime(entry.at) };
      before = Math.max(before, entry.at);
      continue;
    }
    const group = entry.run && grouped.get(entry.run);
    if (!group) {
      const newDay = !before || dayOf(start) !== dayOf(before);
      if (newDay || start - before >= HOUR) {
        above[entry.id] = newDay ? dayAndTime(start) : timeOf(start);
        said = dayAndTime(start);
      }
    }
    before = Math.max(before, endOf(entry));
    last = { id: group ?? entry.id, text: dayAndTime(endOf(entry)) };
  }
  return { above, last: last?.text === said ? null : last };
}
