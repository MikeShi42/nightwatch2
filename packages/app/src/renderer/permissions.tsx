import { UnstyledButton } from '@mantine/core';
import { Button, Chevron } from '@nightwatch/components';
import type { Access, PermissionPage } from '@nightwatch/shared';
import { useCallback, useEffect, useState } from 'react';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';

type Group = PermissionPage['connections'][number]['groups'][number];

const names: Record<Access, string> = {
  allow: 'Allow',
  ask: 'Ask',
  deny: 'Deny',
};
const levels: Access[] = ['allow', 'ask', 'deny'];

/** The same words for one action and for a whole group. */
function Choice(props: {
  label: string;
  now: Access[];
  disabled: boolean;
  onPick: (access: Access) => void;
}) {
  const { label, now, disabled, onPick } = props;
  const same = new Set(now).size === 1;
  return (
    <div className="access-choice" role="group" aria-label={label}>
      {levels.map(access => (
        <UnstyledButton
          type="button"
          key={access}
          data-access={access}
          disabled={disabled}
          aria-pressed={
            now.includes(access) ? (same ? 'true' : 'mixed') : 'false'
          }
          onClick={() => {
            onPick(access);
          }}
        >
          {names[access]}
        </UnstyledButton>
      ))}
    </div>
  );
}

function summary({ actions }: Group): string {
  const kinds = new Set(actions.map(({ access }) => access));
  if (kinds.size === 1)
    return actions
      .map(({ name }, at) =>
        at ? name.charAt(0).toLowerCase() + name.slice(1) : name,
      )
      .join(', ');
  return levels
    .filter(access => kinds.has(access))
    .map(
      access =>
        `${actions.filter(action => action.access === access).length} ${access}`,
    )
    .join(', ');
}

export function Permissions({ agentId }: { agentId: string }) {
  const { state } = useView();
  const [page, setPage] = useState<PermissionPage | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  const load = useCallback(
    () => call('permissions', { agentId }).then(setPage),
    [agentId],
  );
  useEffect(() => {
    void load().catch(() => undefined);
  }, [load, state]);
  if (!page) return null;
  const change = (work: () => Promise<unknown>) => {
    act(async () => {
      await work();
      await load();
    });
  };
  const pick = (connection: string, actions: string[], access: Access) => {
    change(() => call('setAccess', { agentId, connection, actions, access }));
  };
  return (
    <>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
      {page.connections.map(connection => (
        <section
          className="access"
          key={connection.id}
          aria-label={connection.name}
        >
          <div className="access-title">
            <strong>{connection.name}</strong>
            <small className="nw-grow">{connection.note}</small>
            {connection.canSwitch && (
              <UnstyledButton
                type="button"
                role="switch"
                className="knob"
                aria-label={connection.name}
                aria-checked={connection.on}
                disabled={busy}
                onClick={() => {
                  change(() =>
                    call('switchConnection', {
                      agentId,
                      connection: connection.id,
                      on: !connection.on,
                    }),
                  );
                }}
              />
            )}
          </div>
          {connection.groups.map(group => {
            const id = `${connection.id} ${group.name}`;
            return (
              <div className="access-group" key={id}>
                <div className="access-row">
                  <UnstyledButton
                    type="button"
                    className="access-open"
                    aria-expanded={open === id}
                    onClick={() => {
                      setOpen(open === id ? null : id);
                    }}
                  >
                    <Chevron open={open === id} />
                    <strong>{group.name}</strong>
                    <span>{summary(group)}</span>
                  </UnstyledButton>
                  <Choice
                    label={`${connection.name}, ${group.name}`}
                    now={group.actions.map(({ access }) => access)}
                    disabled={busy}
                    onPick={access => {
                      pick(
                        connection.id,
                        group.actions.map(action => action.id),
                        access,
                      );
                    }}
                  />
                </div>
                {open === id && (
                  <div className="access-actions">
                    {group.actions.map(action => (
                      <div className="access-row" key={action.id}>
                        <span className="nw-grow">
                          {action.name}
                          {action.about && <small>{action.about}</small>}
                        </span>
                        <Choice
                          label={action.name}
                          now={[action.access]}
                          disabled={busy}
                          onPick={access => {
                            pick(connection.id, [action.id], access);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
      {page.rules.length > 0 && (
        <section className="rows">
          <h2>Doesn’t need to ask</h2>
          {page.rules.map(({ text }, index) => (
            <div className="setting" key={text}>
              <span className="nw-grow">{text}</span>
              <Button
                kind="quiet"
                aria-label={`Ask again: ${text}`}
                disabled={busy}
                onClick={() => {
                  change(() => call('forgetRule', { agentId, index }));
                }}
              >
                Ask again
              </Button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
