import { UnstyledButton } from '@mantine/core';
import {
  Field,
  TextField,
  AgentIcon,
  Button,
  Chevron,
  Switch,
} from '@nightwatch/components';
import {
  searchProviderNames,
  type Account,
  type AppState,
} from '@nightwatch/shared';
import { useEffect, useRef, useState } from 'react';
import { accounts } from './accounts.tsx';
import { call } from './store.ts';
import { useAction } from './use-action.ts';
import { WebSearchSettings } from './web-search-settings.tsx';

interface Row {
  id: string;
  name: string;
  note: string;
  /** What takes it away, for what can be taken away. */
  remove?: { label: string; does: () => Promise<unknown>; means: string };
}

export function Connections({
  state,
  control,
}: {
  state: AppState;
  /** The name of a control on it to go to. */
  control?: string | undefined;
}) {
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (control)
      content.current
        ?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(control)}"]`)
        ?.focus();
  }, [control]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [users, setUsers] = useState<Record<string, string[]>>({});
  useEffect(() => {
    void call('whoUses').then(setUsers, () => undefined);
  }, [state]);
  const wanted = (...words: string[]) =>
    words.join(' ').toLowerCase().includes(search.trim().toLowerCase());

  const rows: Row[] = [
    ...accounts.flatMap(({ id, name }): Row[] => {
      const address = state[id]?.address;
      return address
        ? [
            {
              id,
              name,
              note: address,
              remove: {
                label: 'Disconnect',
                does: () => call('disconnect', { account: id }),
                means: `Takes the sign-in off this Mac. Agents that need ${name} stop until you connect it again.`,
              },
            },
          ]
        : [];
    }),
    { id: 'web', name: 'Web', note: 'Built in. Search and public pages.' },
    ...state.servers.map(({ id, name, address }): Row => ({
      id,
      name,
      note: address,
      remove: {
        label: 'Remove',
        does: () => call('removeServer', { id }),
        means: 'Forgets the server, its key, and what agents may do with it.',
      },
    })),
  ];
  const shown = rows.filter(({ name, note }) => wanted(name, note));
  const more = accounts.filter(
    ({ id, name, note }) => !state[id] && wanted(name, note),
  );
  const webSearch = wanted(
    'Web search',
    'Cloud model search',
    'Local model search',
    ...Object.values(searchProviderNames),
  );
  return (
    <div className="scroll">
      <div ref={content} className="column connections settings-controls">
        <div className="connections-head">
          <h1>Connections</h1>
          <TextField
            type="search"
            aria-label="Search connections"
            placeholder="Search"
            value={search}
            onChange={event => {
              setSearch(event.target.value);
            }}
          />
        </div>
        {shown.length > 0 && (
          <section className="rows">
            <h2>Connected</h2>
            {shown.map(row => (
              <Connected
                key={row.id}
                row={row}
                state={state}
                users={users[row.id] ?? []}
                open={open === row.id}
                onOpen={() => {
                  setOpen(open === row.id ? null : row.id);
                }}
              />
            ))}
          </section>
        )}
        {more.length > 0 && (
          <section className="rows">
            <h2>Add one</h2>
            {more.map(account => (
              <ToConnect key={account.id} {...account} state={state} />
            ))}
          </section>
        )}
        {!shown.length && !more.length && !webSearch && <p>Nothing matches.</p>}
        <AddServer state={state} />
        {webSearch && <WebSearchSettings state={state} />}
      </div>
    </div>
  );
}

function Connected(props: {
  row: Row;
  state: AppState;
  users: string[];
  open: boolean;
  onOpen: () => void;
}) {
  const { row, state, users, open, onOpen } = props;
  const { id, name, note, remove } = row;
  const { busy, problem, act } = useAction();
  const using = state.agents.filter(agent => users.includes(agent.id));
  return (
    <div className="connection" role="group" aria-label={name}>
      <div className="connection-row">
        <span className="nw-grow">
          <strong>{name}</strong>
          <small>{note}</small>
        </span>
        <span className="connection-users">
          {using.map(agent => (
            <span
              key={agent.id}
              role="img"
              aria-label={agent.name}
              title={agent.name}
            >
              <AgentIcon icon={agent.icon} size={18} />
            </span>
          ))}
        </span>
        <Button kind="quiet" aria-expanded={open} onClick={onOpen}>
          {open ? 'Done' : 'Manage'}
        </Button>
      </div>
      {open && (
        <div className="connection-more">
          {state.agents.map(agent => {
            const on = users.includes(agent.id);
            return (
              <div className="access-row" key={agent.id}>
                <AgentIcon icon={agent.icon} size={18} />
                <span className="nw-grow">{agent.name}</span>
                <Switch
                  aria-label={`${agent.name} can use ${name}`}
                  checked={on}
                  aria-disabled={busy}
                  onClick={() => {
                    if (busy) return;
                    act(() =>
                      call('switchConnection', {
                        agentId: agent.id,
                        connection: id,
                        on: !on,
                      }),
                    );
                  }}
                />
              </div>
            );
          })}
          {remove && (
            <div className="connection-end">
              <small className="nw-grow">{remove.means}</small>
              <Button
                disabled={busy}
                onClick={() => {
                  act(remove.does);
                }}
              >
                {remove.label}
              </Button>
            </div>
          )}
          {problem && (
            <p className="nw-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Google's own page does the signing in. */
function ToConnect(props: {
  id: Account;
  name: string;
  note: string;
  state: AppState;
}) {
  const { id, name, note, state } = props;
  const [address, setAddress] = useState<string | null>(null);
  const { problem, act } = useAction();
  const waiting = state.connecting === id;
  const trouble =
    problem ?? state.problems.find(each => each.id === id)?.detail;
  return (
    <div className="connection" role="group" aria-label={name}>
      <div className="connection-row">
        <span className="nw-grow">
          <strong>{name}</strong>
          <small>{note}</small>
        </span>
        {address === null && !waiting && (
          <Button
            disabled={state.connecting !== null}
            onClick={() => {
              // Most people have one Google account.
              setAddress(state.gmail?.address ?? state.calendar?.address ?? '');
            }}
          >
            Connect
          </Button>
        )}
      </div>
      {(address !== null || waiting) && (
        <form
          className="connection-form"
          onSubmit={event => {
            event.preventDefault();
            if (address?.trim())
              act(() =>
                call('connect', { account: id, address: address.trim() }),
              );
          }}
        >
          <TextField
            type="email"
            aria-label="Your Gmail address"
            placeholder="Your Gmail address"
            autoFocus
            value={address ?? ''}
            disabled={waiting}
            onChange={event => {
              setAddress(event.target.value);
            }}
          />
          <Button
            kind="main"
            type="submit"
            disabled={state.connecting !== null}
          >
            {waiting ? 'Waiting for Google' : 'Sign in'}
          </Button>
          <Button
            kind="quiet"
            onClick={() => {
              setAddress(null);
              if (waiting) act(() => call('cancelConnect'));
            }}
          >
            Cancel
          </Button>
        </form>
      )}
      {trouble && !waiting && (
        <p className="nw-problem" role="alert">
          {trouble}
        </p>
      )}
    </div>
  );
}

/**
 * Everything else there is to connect, for whoever wants more than the job
 * needs. What is ticked, the new agent can use.
 */
export function MoreConnections({
  state,
  besides,
  picked,
  onPick,
}: {
  state: AppState;
  /** Shown already. */
  besides: Account[];
  picked: string[];
  onPick: (id: string, on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const rest = accounts.filter(({ id }) => !besides.includes(id));
  const ready = [
    ...rest.flatMap(({ id, name }) => {
      const address = state[id]?.address;
      return address ? [{ id, name, note: address }] : [];
    }),
    ...state.servers.map(({ id, name, address }) => ({
      id,
      name,
      note: address,
    })),
  ];
  return (
    <div className="more-connections">
      <UnstyledButton
        type="button"
        className="work-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        Add more connections
        <Chevron open={open} />
      </UnstyledButton>
      {open && (
        <>
          {ready.map(({ id, name, note }) => (
            <label className="connection-row" key={id}>
              <span className="nw-grow">
                <strong>{name}</strong>
                <small>{note}</small>
              </span>
              <Field
                type="checkbox"
                aria-label={`Use ${name}`}
                checked={picked.includes(id)}
                onChange={({ target }) => {
                  onPick(id, target.checked);
                }}
              />
            </label>
          ))}
          {rest
            .filter(({ id }) => !state[id])
            .map(account => (
              <ToConnect key={account.id} {...account} state={state} />
            ))}
          <AddServer
            state={state}
            note="Your agent asks you before each thing it does with a server of yours."
          />
        </>
      )}
    </div>
  );
}

function AddServer({
  state,
  note = 'New connections start off for every agent. You turn them on here, or in each agent’s permissions.',
}: {
  state: AppState;
  note?: string;
}) {
  const [address, setAddress] = useState('');
  const [key, setKey] = useState('');
  /** Why it wants a key, once it has said so. */
  const [needsKey, setNeedsKey] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  const waiting = busy && state.connecting === 'server';
  return (
    <section className="rows">
      <h2>Your own</h2>
      <form
        className="connection-form"
        onSubmit={event => {
          event.preventDefault();
          if (!address.trim()) return;
          act(async () => {
            const answer = await call('addServer', {
              address,
              ...(needsKey && key ? { key } : {}),
            });
            setNeedsKey(answer.needsKey);
            setKey('');
            if (!answer.needsKey) setAddress('');
          });
        }}
      >
        <TextField
          aria-label="MCP server address"
          placeholder="Paste an MCP server address"
          value={address}
          disabled={busy}
          onChange={event => {
            setAddress(event.target.value);
            setNeedsKey(null);
          }}
        />
        {needsKey && (
          <TextField
            type="password"
            aria-label="Key for this server"
            placeholder="Key"
            autoFocus
            value={key}
            disabled={busy}
            onChange={event => {
              setKey(event.target.value);
            }}
          />
        )}
        <Button type="submit" disabled={busy || state.connecting !== null}>
          {waiting ? 'Connecting' : 'Add server'}
        </Button>
        {waiting && (
          <Button kind="quiet" onClick={() => void call('cancelConnect')}>
            Cancel
          </Button>
        )}
      </form>
      {(problem ?? needsKey) && !busy ? (
        <p className="nw-problem" role="alert">
          {problem ?? needsKey}
        </p>
      ) : (
        <p>
          {waiting
            ? 'If a sign-in page opened in your browser, finish there.'
            : note}
        </p>
      )}
    </section>
  );
}
