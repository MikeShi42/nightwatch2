import {
  startsTurn,
  type ChatEntry,
  type HeldAction,
} from '@nightwatch/shared';
import { createContext } from 'react';

/** What an agent came back with, where that happened in the chat. */
export interface Results {
  kind: 'results';
  id: string;
  at: number;
  items: HeldAction[];
  run?: undefined;
}
/** What an agent took off the list, where it did. */
export interface Cleared extends Omit<Results, 'kind'> {
  kind: 'cleared';
}
export type Shown = ChatEntry | Results | Cleared;

/**
 * Puts items after what was said when they came, once that turn is over. The
 * chat says what happened, and the list beside it says what is open now. So
 * one with no place in the chat is only on the list.
 */
export function withResults(
  chat: string,
  entries: ChatEntry[],
  held: HeldAction[],
): Shown[] {
  const placed = new Map<number, HeldAction[]>();
  for (const each of held) {
    const at = entries.findIndex(({ id }) => id === each.after?.[chat]);
    if (at === -1) continue;
    const next = entries.findIndex(
      (entry, index) => index > at && startsTurn(entry),
    );
    const end = (next === -1 ? entries.length : next) - 1;
    placed.set(end, [...(placed.get(end) ?? []), each]);
  }
  return entries.flatMap((entry, at): Shown[] => {
    const items = placed.get(at);
    if (!items) return [entry];
    const open = items.filter(({ status }) => status !== 'cleared');
    const gone = items.filter(({ status }) => status === 'cleared');
    // Named after the first item, because the turn can still grow.
    const group = <K extends 'results' | 'cleared'>(
      kind: K,
      some: HeldAction[],
      at: number,
    ) =>
      some.length
        ? [{ kind, id: `${kind}-${some[0]?.id}`, at, items: some }]
        : [];
    return [
      entry,
      ...group(
        'results',
        open,
        Math.max(...open.map(({ createdAt }) => createdAt)),
      ),
      ...group(
        'cleared',
        gone,
        Math.max(...gone.map(({ decidedAt }) => decidedAt ?? 0)),
      ),
    ];
  });
}

/** The daemon names a page's place in its agent's chat after the page. */
export const pageEntryId = (pageId: string) => `page-${pageId}`;

/** Which of the lists on screen has the keys, so one press answers one thing. */
export const ActiveList = createContext<{
  active: string | undefined;
  use: (list: string, history: boolean) => void;
} | null>(null);
