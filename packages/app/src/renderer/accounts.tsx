import { ConnectCard } from '@nightwatch/components';
import type { Account, AppState } from '@nightwatch/shared';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

const accounts: { id: Account; name: string; note: string }[] = [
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
}: {
  state: AppState;
  title: string;
  note?: string;
}) {
  const { problem, act } = useAction();
  return (
    <ConnectCard
      title={title}
      {...(note ? { note } : {})}
      connections={accounts.map(account => ({
        ...account,
        address: state[account.id]?.address ?? null,
      }))}
      connecting={state.connecting}
      problem={
        problem ??
        state.problems.find(({ id }) => id === 'gmail' || id === 'calendar')
          ?.detail ??
        null
      }
      onConnect={(id, address) => {
        act(() => call('connect', { account: id as Account, address }));
      }}
    />
  );
}
