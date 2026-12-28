import {
  formatTokens,
  type AgentDetail,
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

/** Asks for a connection an agent needs. */
export function ConnectCard(props: {
  address: string | null;
  connecting: boolean;
  problem: string | null;
  onConnect: (address: string) => void;
}) {
  const { address, connecting, problem, onConnect } = props;
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  return (
    <Card
      icon="star"
      title="Connect Gmail to start"
      note="You sign in on Google’s own page"
    >
      <Well>
        <div className="nw-connection">
          <span className="nw-grow">
            <span className="nw-line nw-medium">Gmail</span>
            <span className="nw-line nw-muted">
              {address ?? 'Reads and drafts. Asks before it archives or sends.'}
            </span>
          </span>
          {address ? (
            <span className="nw-good">Connected</span>
          ) : (
            !asking && (
              <Button
                kind="main"
                onClick={() => {
                  setAsking(true);
                }}
              >
                Connect
              </Button>
            )
          )}
        </div>
        {!address && asking && (
          <form
            className="nw-address"
            onSubmit={event => {
              event.preventDefault();
              if (typed.trim()) onConnect(typed.trim());
            }}
          >
            <input
              type="email"
              aria-label="Your Gmail address"
              placeholder="Your Gmail address"
              autoFocus
              value={typed}
              disabled={connecting}
              onChange={event => {
                setTyped(event.target.value);
              }}
            />
            <Button kind="main" type="submit" disabled={connecting}>
              {connecting ? 'Waiting for Google' : 'Continue'}
            </Button>
          </form>
        )}
      </Well>
      {problem && !address && !connecting && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </Card>
  );
}
