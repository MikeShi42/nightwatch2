import { ReviewItem, type Decision } from '@nightwatch/components';
import type { AppState, HeldAction } from '@nightwatch/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EmailView } from './email.tsx';
import { call } from './store.ts';

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(target.closest('input:not([type=checkbox]), textarea, select'));

/** The open list. J and K move, E approves, X is not now. */
export function ReviewItems({
  items,
  state,
  closed = false,
}: {
  items: HeldAction[];
  state: AppState;
  /** Starts with every row shut. */
  closed?: boolean;
}) {
  const [picked, setPicked] = useState<string | null | undefined>(
    closed ? null : undefined,
  );
  const [problems, setProblems] = useState<Partial<Record<string, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const waiting = items.filter(({ status }) => status === 'pending');
  // Until the user picks one, the first that still needs them is open.
  const open =
    picked === null
      ? null
      : (items.find(({ id }) => id === picked)?.id ?? waiting[0]?.id ?? null);

  const answer = useCallback(
    (held: HeldAction, work: () => Promise<unknown>) => {
      setBusy(held.id);
      setProblems(before => ({ ...before, [held.id]: undefined }));
      const after = waiting.find(({ id }) => id !== held.id)?.id;
      void work()
        .then(() => {
          setPicked(after);
        })
        .catch((error: unknown) => {
          setProblems(before => ({
            ...before,
            [held.id]: (error as Error).message,
          }));
        })
        .finally(() => {
          setBusy(null);
        });
    },
    [waiting],
  );
  const decline = (held: HeldAction) => {
    answer(held, () => call('decline', { heldId: held.id }));
  };

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat)
        return;
      if (typing(event.target) || busy) return;
      const at = waiting.findIndex(({ id }) => id === open);
      const held = waiting[at];
      const move = (to: number) => {
        const next = waiting[Math.min(Math.max(to, 0), waiting.length - 1)];
        if (next) setPicked(next.id);
      };
      if (event.key === 'j') move(at + 1);
      else if (event.key === 'k') move(at === -1 ? 0 : at - 1);
      else if (event.key === 'e')
        root.current
          ?.querySelector<HTMLButtonElement>('[data-approve]:not(:disabled)')
          ?.click();
      else if (event.key === 'x' && held) decline(held);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  });

  return (
    <div ref={root}>
      {items.map(held => (
        <ReviewItem
          // A new batch under the same topic starts with fresh ticks.
          key={held.id}
          held={held}
          icon={state.agents.find(({ id }) => id === held.agentId)?.icon ?? ''}
          open={held.id === open}
          busy={busy === held.id}
          problem={problems[held.id]}
          onToggle={() => {
            setPicked(held.id === open ? null : held.id);
          }}
          onApprove={({ include, edits }: Decision) => {
            answer(held, () =>
              call('approve', { heldId: held.id, include, edits }),
            );
          }}
          onDecline={() => {
            decline(held);
          }}
          drawEmail={(id, text) => <EmailView id={id} text={text} />}
          onNext={choice => {
            answer(held, () => call('answerNext', { heldId: held.id, choice }));
          }}
        />
      ))}
    </div>
  );
}

export const KeyHints = () => (
  <div className="keys" aria-hidden="true">
    <span>
      <b>J K</b> move
    </span>
    <span>
      <b>E</b> approve
    </span>
    <span>
      <b>X</b> not now
    </span>
    <span>
      <b>/</b> message Main
    </span>
  </div>
);
