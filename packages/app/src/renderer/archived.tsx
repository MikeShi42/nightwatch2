import { AgentIcon, Button } from '@nightwatch/components';
import type { AppState } from '@nightwatch/shared';
import { useState } from 'react';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

const dayWords = (at: number) =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

/** Agents that were put away. They can come back, or be deleted for good. */
export function Archived({
  state,
  onRestored,
}: {
  state: AppState;
  onRestored: (agentId: string) => void;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  return (
    <div className="scroll">
      <div className="column settings settings-controls">
        <section>
          <p>
            Archived agents don’t run. They keep their chat, memory and
            settings.
          </p>
          {state.archived.map(({ id, name, icon, archivedAt }) => (
            <div key={id} className="setting" role="group" aria-label={name}>
              <AgentIcon icon={icon} />
              <span className="nw-grow">
                {deleting === id ? `Delete ${name} for good?` : name}
                <small>
                  {deleting === id
                    ? 'Its chat, memory, settings and everything it made go too. This can’t be undone.'
                    : archivedAt > 0 && `Archived ${dayWords(archivedAt)}`}
                </small>
              </span>
              {deleting === id ? (
                <>
                  <Button
                    kind="main"
                    disabled={busy}
                    onClick={() => {
                      act(async () => {
                        await call('deleteAgent', { agentId: id });
                        setDeleting(null);
                      });
                    }}
                  >
                    Delete for good
                  </Button>
                  <Button
                    kind="quiet"
                    onClick={() => {
                      setDeleting(null);
                    }}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      act(async () => {
                        await call('restoreAgent', { agentId: id });
                        onRestored(id);
                      });
                    }}
                  >
                    Restore
                  </Button>
                  <Button
                    kind="quiet"
                    onClick={() => {
                      setDeleting(id);
                    }}
                  >
                    Delete
                  </Button>
                </>
              )}
            </div>
          ))}
          {!state.archived.length && <p>Nothing here.</p>}
          {problem && (
            <p className="nw-problem" role="alert">
              {problem}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
