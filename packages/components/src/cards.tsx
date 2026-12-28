import {
  formatTokens,
  plural,
  type AgentDetail,
  type Change,
  type RunProgress,
} from '@nightwatch/shared';
import { useState } from 'react';
import { Button, Card, Fact, Well } from './ui.tsx';

/** Work in progress, with what it costs as it goes. */
export function ProgressCard(props: {
  icon: string;
  run: RunProgress;
  onStop: () => void;
}) {
  const { icon, run, onStop } = props;
  const total = run.total ?? 0;
  return (
    <Card
      icon={icon}
      title={total ? `${run.label} ${run.done} of ${total}` : run.label}
      note={
        <span className="nw-number">
          {formatTokens(run.tokens)} tokens so far
        </span>
      }
      aside={<Button onClick={onStop}>Stop</Button>}
    >
      <div className="nw-progress" aria-hidden="true">
        <div style={{ width: `${total ? (run.done / total) * 100 : 0}%` }} />
      </div>
    </Card>
  );
}

const sentence = (words: string[]) => {
  const text = words.join(', ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** What an agent is for, and what it may do. */
export function AgentCard(props: {
  icon: string;
  agent: AgentDetail;
  onSave: (instructions: string) => void;
}) {
  const { icon, agent, onSave } = props;
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Card
      icon={icon}
      title={agent.name}
      note={
        draft === null ? (
          <span className="nw-text">{agent.instructions}</span>
        ) : (
          <textarea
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
      <Well>
        {agent.runs && <Fact name="Runs" value={agent.runs} />}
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
      <div className="nw-buttons">
        {draft === null ? (
          <Button
            onClick={() => {
              setDraft(agent.instructions);
            }}
          >
            Edit
          </Button>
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
}) {
  const { title, note, connections, connecting, problem } = props;
  const { onConnect, onCancel } = props;
  const [asking, setAsking] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  // Most people have one Google account, so it isn't asked for twice.
  const known = connections.find(({ address }) => address)?.address ?? '';
  return (
    <Card icon="star" title={title} note={note}>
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
                <input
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
                  {connecting === id ? 'Waiting for Google' : 'Continue'}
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
      {problem && !connecting && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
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
              <span className="nw-line nw-medium">{title}</span>
              {now && (
                <span className="nw-line nw-muted">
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
