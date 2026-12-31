import { Progress } from '@mantine/core';
import { Field, TextArea, Button, Buttons, Card, Fact, Well } from './ui.tsx';
import type { AgentIconValue } from '@nightwatch/shared';
import {
  plural,
  skillTitle,
  type AgentCardDetails,
  type Change,
  type RunProgress,
} from '@nightwatch/shared';
import { useState, type ReactNode } from 'react';

/** Work in progress, with what it costs as it goes. */
export function ProgressCard(props: {
  icon: AgentIconValue;
  run: RunProgress;
  onStop: () => void;
  /** Goes to the agent's chat, when this isn't it. */
  onOpen?: (() => void) | undefined;
}) {
  const { icon, run, onStop, onOpen } = props;
  const total = run.total ?? 0;
  const percent = total ? (run.done / total) * 100 : 0;
  return (
    <Card
      icon={icon}
      title={total ? `${run.label} ${run.done} of ${total}` : run.label}
      aside={
        <Buttons>
          {onOpen && (
            <Button kind="quiet" onClick={onOpen}>
              Open
            </Button>
          )}
          <Button onClick={onStop}>Stop</Button>
        </Buttons>
      }
    >
      <Progress
        className="nw-progress"
        value={percent}
        aria-hidden="true"
        styles={{ section: { width: `${percent}%` } }}
      />
    </Card>
  );
}

const sentence = (words: string[]) => {
  const text = words.join(', ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** What an agent is for, and what it may do. */
export function AgentCard(props: {
  icon: AgentIconValue;
  agent: AgentCardDetails;
  onSave?: (instructions: string) => void;
  /** Goes to its chat, when this isn't it. */
  onOpen?: (() => void) | undefined;
}) {
  const { icon, agent, onSave, onOpen } = props;
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Card
      icon={icon}
      title={agent.name}
      note={
        draft === null ? (
          <span className="nw-text">{agent.instructions}</span>
        ) : (
          <TextArea
            className="nw-editor"
            aria-label="Instructions"
            rows={6}
            autoFocus
            value={draft}
            onChange={event => {
              setDraft(event.target.value);
            }}
          />
        )
      }
    >
      {agent.runs ||
      agent.skills.length ||
      agent.allowed.length ||
      agent.asks.length ||
      agent.denied.length ? (
        <Well>
          {agent.runs && <Fact name="Runs" value={agent.runs} />}
          {agent.skills.length > 0 && (
            <Fact
              name="Skills"
              value={agent.skills.map(skillTitle).join(', ')}
            />
          )}
          {agent.allowed.length > 0 && (
            <Fact name="On its own" value={sentence(agent.allowed)} />
          )}
          {agent.asks.length > 0 && (
            <Fact name="Asks first" value={sentence(agent.asks)} />
          )}
          {agent.denied.length > 0 && (
            <Fact name="Never" value={sentence(agent.denied)} />
          )}
        </Well>
      ) : null}
      {onSave && (
        <div className="nw-buttons">
          {draft === null ? (
            <>
              {onOpen && <Button onClick={onOpen}>Open {agent.name}</Button>}
              <Button
                onClick={() => {
                  setDraft(agent.instructions);
                }}
              >
                Edit
              </Button>
            </>
          ) : (
            <>
              <Button
                kind="main"
                disabled={!draft.trim()}
                onClick={() => {
                  onSave(draft);
                  setDraft(null);
                }}
              >
                Save
              </Button>
              <Button
                kind="quiet"
                onClick={() => {
                  setDraft(null);
                }}
              >
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

export interface Connection {
  id: string;
  name: string;
  note: string;
  address: string | null;
}

/** Accounts to connect. Google's own page does the signing in. */
export function ConnectCard(props: {
  title: string;
  note?: string;
  connections: Connection[];
  /** Which one is waiting for Google. */
  connecting: string | null;
  problem: string | null;
  onConnect: (id: string, address: string) => void;
  onCancel: () => void;
  /** What comes after the accounts, such as the way on. */
  children?: ReactNode;
}) {
  const { title, note, connections, connecting, problem } = props;
  const { onConnect, onCancel } = props;
  const [asking, setAsking] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  // Most people have one Google account, so it isn't asked for twice.
  const known = connections.find(({ address }) => address)?.address ?? '';
  return (
    <Card icon="star" title={title} note={note}>
      {connections.length > 0 && (
        <Well>
          {connections.map(({ id, name, note: about, address }, index) => (
            <div key={id} role="group" aria-label={name}>
              <div className="nw-connection">
                <span className="nw-grow">
                  <span className="nw-line nw-medium">{name}</span>
                  <span className="nw-line nw-muted">{address ?? about}</span>
                </span>
                {address ? (
                  <span className="nw-good">Connected</span>
                ) : (
                  asking !== id && (
                    <Button
                      kind={index ? 'plain' : 'main'}
                      disabled={connecting !== null}
                      onClick={() => {
                        setTyped(known);
                        setAsking(id);
                      }}
                    >
                      Connect
                    </Button>
                  )
                )}
              </div>
              {!address && asking === id && (
                <form
                  className="nw-address"
                  onSubmit={event => {
                    event.preventDefault();
                    if (typed.trim()) onConnect(id, typed.trim());
                  }}
                >
                  <Field
                    type="email"
                    aria-label="Your Gmail address"
                    placeholder="Your Gmail address"
                    autoFocus
                    value={typed}
                    disabled={connecting !== null}
                    onChange={event => {
                      setTyped(event.target.value);
                    }}
                  />
                  <Button
                    kind="main"
                    type="submit"
                    disabled={connecting !== null}
                  >
                    {connecting === id ? 'Waiting for Google' : 'Sign in'}
                  </Button>
                  <Button
                    kind="quiet"
                    onClick={() => {
                      setAsking(null);
                      if (connecting === id) onCancel();
                    }}
                  >
                    Cancel
                  </Button>
                </form>
              )}
            </div>
          ))}
        </Well>
      )}
      {problem && !connecting && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
      {props.children}
    </Card>
  );
}

/** What was changed, and a way back. The app fills this in, never an agent. */
export function ReceiptCard(props: {
  changes: Change[];
  busy: boolean;
  problem: string | null;
  onUndo: (id: number) => void;
}) {
  const { changes, busy, problem, onUndo } = props;
  const one = changes.length === 1;
  return (
    <Card
      icon="star"
      title={`Changed ${plural(changes.length, changes.every(({ now }) => now) ? 'setting' : 'thing')}`}
      note={
        one
          ? 'You asked for it'
          : `You asked for ${changes.length === 2 ? 'both' : 'these'}`
      }
    >
      <Well>
        {changes.map(({ id, title, was, now, undone }) => (
          <div
            className="nw-connection"
            key={id}
            role="group"
            aria-label={title}
          >
            <span className="nw-grow">
              <span className="nw-text nw-medium">{title}</span>
              {now && (
                <span className="nw-text nw-muted">
                  {was} to {now}
                </span>
              )}
            </span>
            {undone ? (
              <span className="nw-muted">Undone</span>
            ) : (
              <Button
                kind="quiet"
                disabled={busy}
                aria-label={`Undo ${title}`}
                onClick={() => {
                  onUndo(id);
                }}
              >
                Undo
              </Button>
            )}
          </div>
        ))}
      </Well>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </Card>
  );
}
