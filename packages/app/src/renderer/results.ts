import type { ChatEntry, HeldAction } from '@nightwatch/shared';
import { createContext } from 'react';

/** What an agent came back with, where that happened in the chat. */
export interface Results {
  kind: 'results';
  id: string;
  at: number;
  items: HeldAction[];
  run?: undefined;
}
export type Shown = ChatEntry | Results;

/** Where someone or something else starts to speak. */
const startsTurn = (entry: ChatEntry) =>
  entry.kind === 'user' ||
  entry.kind === 'note' ||
  (entry.kind === 'agent-message' && entry.direction === 'incoming') ||
  entry.kind === 'list' ||
  (entry.kind === 'work' && entry.cause !== null);

/**
 * Puts results after what was said when they came, once that turn is over, so
 * anything new is always further down. In Main's chat that starts once the user
 * has said something below the list. `rest` has no place of its own.
 */
export function withResults(
  chat: string,
  entries: ChatEntry[],
  held: HeldAction[],
  listId?: string,
): { shown: Shown[]; rest: HeldAction[] } {
  const from =
    entries.findIndex(
      entry => entry.kind === 'list' && entry.listId === listId,
    ) + 1;
  const first =
    chat === 'main'
      ? entries.findIndex(({ kind }, at) => at >= from && kind === 'user')
      : 0;
  const placed = new Map<number, HeldAction[]>();
  const rest: HeldAction[] = [];
  for (const each of held) {
    const after = each.after?.[chat];
    const at = entries.findIndex(({ id }) => id === after);
    if (at === -1 || first === -1 || at < first) {
      rest.push(each);
      continue;
    }
    const next = entries.findIndex(
      (entry, index) => index > at && startsTurn(entry),
    );
    const end = (next === -1 ? entries.length : next) - 1;
    placed.set(end, [...(placed.get(end) ?? []), each]);
  }
  return {
    rest,
    shown: entries.flatMap((entry, at): Shown[] => {
      const items = placed.get(at);
      if (!items) return [entry];
      const came = Math.max(...items.map(({ createdAt }) => createdAt));
      return [
        entry,
        { kind: 'results', id: `results-${entry.id}`, at: came, items },
      ];
    }),
  };
}

/** The daemon names a page's place in its agent's chat after the page. */
export const pageEntryId = (pageId: string) => `page-${pageId}`;

/**
 * Whether a list would only say again what the chat already shows: one report,
 * drawn in full. Several things are worth a list, to look through quickly.
 */
export function repeatsPage(items: HeldAction[], entries: Shown[]): boolean {
  const [only, ...others] = items;
  return (
    only?.component === 'page' &&
    others.length === 0 &&
    entries.some(entry => entry.kind === 'page' && entry.pageId === only.pageId)
  );
}

/** Which of the lists in a chat has the keys, so one press answers one thing. */
export const ActiveList = createContext<{
  active: string | undefined;
  use: (list: string, history: boolean) => void;
} | null>(null);
