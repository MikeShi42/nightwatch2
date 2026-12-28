import { ConnectCard } from '@nightwatch/components';
import type { Account, AppState } from '@nightwatch/shared';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

export const accounts: { id: Account; name: string; note: string }[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    note: 'Reads and drafts. Asks before it archives or sends.',
  },
  {
    id: 'calendar',
    name: 'Google Calendar',
    note: 'Sees when you’re free. Asks before it changes anything.',
  },
];

/** The accounts Nightwatch can use, connected or not. */
export function Accounts({
  state,
  title,
  note,
  only = accounts.map(({ id }) => id),
}: {
  state: AppState;
  title: string;
  note?: string;
  /** The ones to show, first things first. */
  only?: Account[];
}) {
  const { problem, act } = useAction();
  return (
    <ConnectCard
      title={title}
      {...(note ? { note } : {})}
      connections={only.flatMap(id =>
        accounts
          .filter(account => account.id === id)
          .map(account => ({
            ...account,
            address: state[id]?.address ?? null,
          })),
      )}
      connecting={state.connecting}
      problem={
        problem ??
        state.problems.find(({ id }) => id === 'gmail' || id === 'calendar')
          ?.detail ??
        null
      }
      onCancel={() => {
        act(() => call('cancelConnect'));
      }}
      onConnect={(id, address) => {
        act(() => call('connect', { account: id as Account, address }));
      }}
    />
  );
}
