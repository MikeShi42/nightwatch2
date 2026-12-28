import { Button } from '@nightwatch/components';
import type { AppState } from '@nightwatch/shared';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

const MOST = 8;

/** What was changed lately and by whom, whether in chat, here or elsewhere. */
export function RecentChanges({ state }: { state: AppState }) {
  const { busy, problem, act } = useAction();
  const changes = state.changes.slice(0, MOST);
  if (!changes.length) return null;
  const who = (by: string) =>
    by === 'user'
      ? 'you'
      : by === 'outside'
        ? 'another program'
        : (state.agents.find(({ id }) => id === by)?.name ?? 'an agent');
  return (
    <section className="rows">
      <h2>Recent changes</h2>
      {changes.map(({ id, at, by, title, was, now, undone }) => (
        <div className="setting" key={id} role="group" aria-label={title}>
          <span className="nw-grow">
            {title}
            <small>
              {now && `${was} to ${now}, `}
              by {who(by)},{' '}
              {new Date(at).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </small>
          </span>
          {undone ? (
            <small>Undone</small>
          ) : (
            <Button
              kind="quiet"
              disabled={busy}
              aria-label={`Undo ${title}`}
              onClick={() => {
                act(() => call('undo', { changeId: id }));
              }}
            >
              Undo
            </Button>
          )}
        </div>
      ))}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
