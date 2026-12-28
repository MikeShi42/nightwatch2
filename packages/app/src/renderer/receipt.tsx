import { ReceiptCard } from '@nightwatch/components';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';

/** What an agent changed about Nightwatch, each with a way back. */
export function Receipt({ ids }: { ids: number[] }) {
  const { state } = useView();
  const { busy, problem, act } = useAction();
  const changes = (state?.changes ?? [])
    .filter(({ id }) => ids.includes(id))
    .sort((a, b) => a.id - b.id);
  if (!changes.length) return null;
  return (
    <ReceiptCard
      changes={changes}
      busy={busy}
      problem={problem}
      onUndo={changeId => {
        act(() => call('undo', { changeId }));
      }}
    />
  );
}
