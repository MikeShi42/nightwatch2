import type { AppState, HeldAction } from '@nightwatch/shared';
import { useState } from 'react';

/** What is there, with what the user has handled since the list was made. */
function current(state: AppState): HeldAction[] {
  const since = state.list?.createdAt ?? 0;
  return state.held.filter(
    held =>
      held.component !== 'suggestion' &&
      held.status !== 'cleared' &&
      (['pending', 'executing'].includes(held.status) ||
        (held.decidedAt ?? 0) >= since),
  );
}

/** Setup is still what Main's page is about, until there is a first list. */
export const startsFresh = (state: AppState) =>
  state.setup.stage !== 'done' ||
  (state.setup.agentId !== null && !state.list && !state.missed);

/** What the first run found is shown in Main's chat, where setup told it. */
export const foundInSetup = (state: AppState): HeldAction[] =>
  startsFresh(state) && state.setup.firstRun
    ? current(state).filter(({ agentId }) => agentId === state.setup.agentId)
    : [];

/** What belongs on the list beside a chat. */
export function listItems(state: AppState, chat = 'main'): HeldAction[] {
  if (chat !== 'main')
    return current(state).filter(({ agentId }) => agentId === chat);
  const found = foundInSetup(state);
  return current(state).filter(held => !found.includes(held));
}

export const isOpen = ({ status, later }: HeldAction) =>
  status === 'pending' && later === undefined;

export const clearedItems = (state: AppState, chat = 'main') =>
  state.held.filter(
    ({ agentId, status, cleared }) =>
      status === 'cleared' &&
      !cleared?.seen &&
      (chat === 'main' || agentId === chat),
  );

/** How many wait for the user to do something. */
export const needCount = (state: AppState, chat = 'main') =>
  listItems(state, chat).filter(held => isOpen(held) && held.needsYou).length;

const levels = ['Action needed', 'Important', 'FYI'] as const;
const levelOf = (
  { needsYou, important, topic }: HeldAction,
  state: AppState,
) => (needsYou ? 0 : important || state.list?.raised.includes(topic) ? 1 : 2);

export interface Section {
  title: string | null;
  items: HeldAction[];
}
export type Grouping = 'agent' | 'urgency';

/** Problems come first. Then what Main chose, in its order. */
export function inSections(
  held: HeldAction[],
  state: AppState,
  by: Grouping = 'urgency',
): Section[] {
  const { topics = [] } = state.list ?? {};
  const place = ({ topic, component }: HeldAction) => {
    if (component === 'problem') return -1;
    const at = topics.indexOf(topic);
    return at === -1 ? topics.length : at;
  };
  const items = held
    .filter(({ component }) => component !== 'suggestion')
    .sort(
      (a, b) => levelOf(a, state) - levelOf(b, state) || place(a) - place(b),
    );
  const sections =
    by === 'agent'
      ? state.agents.map(({ id, name }) => ({
          title: name,
          items: items.filter(({ agentId }) => agentId === id),
        }))
      : levels.map((title, level) => ({
          title,
          items: items.filter(each => levelOf(each, state) === level),
        }));
  return sections.filter(section => section.items.length);
}

/**
 * The number of each item, by its id. They hold still while the user works
 * through the list, so "four" stays four. `list` is what starts them again.
 */
export function useNumbers(list: string, open: string[]): string[] {
  const [known, setKnown] = useState({ list, ids: open });
  const kept = known.list === list && open.length ? known.ids : [];
  const added = open.filter(id => !kept.includes(id));
  if (known.list === list && !added.length && kept === known.ids) return kept;
  const ids = [...kept, ...added];
  if (known.list !== list || ids.length !== known.ids.length)
    setKnown({ list, ids });
  return ids;
}
