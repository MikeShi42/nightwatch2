import {
  AgentCard,
  Button,
  Buttons,
  ProgressCard,
} from '@nightwatch/components';
import { plural, type AgentDetail, type AppState } from '@nightwatch/shared';
import { useEffect, useState } from 'react';
import { Accounts } from './accounts.tsx';
import { ReviewItems } from './review-list.tsx';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';

/** The first conversation. It's written here, so it's the same every time. */
export function FirstRun({
  state,
  onSomethingOff,
}: {
  state: AppState;
  onSomethingOff: () => void;
}) {
  const { stage, firstRun } = state.setup;
  const { busy, problem, act } = useAction();
  // Without another model, everything waits for this one.
  const downloading =
    state.download !== null && state.download.id === state.model?.id;
  const inbox = state.agents.find(({ id }) => id === 'inbox');
  const connect = (
    <Accounts
      state={state}
      title="Connect Gmail to start"
      note="Your calendar is optional"
    />
  );
  const alert = problem && (
    <p className="nw-problem" role="alert">
      {problem}
    </p>
  );
  if (stage === 'job')
    return (
      <>
        <div className="welcome">
          <h1>Hi, I’m Main.</h1>
          <p>
            I set up agents that work while you’re away, then bring you a short
            list of what needs you. They ask before doing anything you can’t
            undo.
          </p>
          <p>
            <strong>What should we start with?</strong>
          </p>
        </div>
        <div className="jobs">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              act(() => call('chooseJob', { job: 'inbox' }));
            }}
          >
            <span>Clear my inbox</span>
            <small>Drafts replies, clears the noise</small>
          </button>
        </div>
        {alert}
      </>
    );
  if (stage === 'connect')
    return (
      <>
        <div className="mine">Clear my inbox</div>
        <p>
          Good place to start. I need to see your Gmail for that. Your calendar
          is optional, and lets drafts offer times you’re free.
        </p>
        {connect}
        {state.gmail ? (
          <>
            <p>
              Gmail is connected. I’ll set up an agent, then you can run it once
              and see how it does.
            </p>
            <Buttons>
              <Button
                kind="main"
                disabled={busy}
                onClick={() => {
                  act(() => call('createFirstAgent'));
                }}
              >
                See the agent
              </Button>
            </Buttons>
          </>
        ) : (
          <Buttons>
            <Button
              kind="quiet"
              disabled={busy || state.connecting !== null}
              onClick={() => {
                act(() => call('createFirstAgent'));
              }}
            >
              Skip, set it up without email
            </Button>
          </Buttons>
        )}
        {alert}
      </>
    );

  const run = state.runs.find(({ agentId }) => agentId === 'inbox');
  const finish = (outcome: 'nightly' | 'wait') => {
    act(() => call('finishSetup', { outcome }));
  };
  const held = state.held.filter(({ agentId }) => agentId === 'inbox');
  return (
    <>
      <p>
        I made an agent called <strong>Inbox</strong>. Here’s what I told it to
        do.
      </p>
      <NewAgentCard agentId="inbox" />
      {stage === 'agent' && !state.gmail && (
        <>
          <p>It needs your Gmail before it can run.</p>
          {connect}
          <Buttons>
            <Button
              kind="quiet"
              onClick={() => {
                finish('wait');
              }}
            >
              Later
            </Button>
          </Buttons>
        </>
      )}
      {stage === 'agent' && state.gmail && (
        <>
          <p>
            Run it once and see how it does. It will go through the email that
            came in since yesterday, and ask you before it archives or sends
            anything.
            {downloading && ' It can start as soon as the model is here.'}
          </p>
          <Buttons>
            <Button
              kind="main"
              disabled={busy || downloading}
              onClick={() => {
                act(() => call('runAgent', { agentId: 'inbox' }));
              }}
            >
              Run it once
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                finish('wait');
              }}
            >
              Wait for tonight
            </Button>
          </Buttons>
        </>
      )}
      {stage === 'running' && run && (
        <>
          <p>
            Inbox is running. You can leave this, and I’ll tell you when it’s
            done.
          </p>
          <ProgressCard
            icon={inbox?.icon ?? 'inbox'}
            run={run}
            onStop={() => {
              act(() => call('stop', { agentId: 'inbox' }));
            }}
          />
        </>
      )}
      {stage === 'check' && firstRun && (
        <>
          <p>
            {firstRun.error
              ? `Inbox stopped before it finished. ${firstRun.error}`
              : `Inbox went through ${plural(firstRun.emails, 'email')}. ${
                  held.length
                    ? 'It needs a yes on these.'
                    : 'Nothing in there needs you.'
                }`}
          </p>
          {held.length > 0 && (
            <ReviewItems
              sections={[{ title: null, items: held }]}
              state={state}
            />
          )}
          <Buttons>
            {firstRun.error ? (
              <Button
                kind="main"
                disabled={busy}
                onClick={() => {
                  act(() => call('runAgent', { agentId: 'inbox' }));
                }}
              >
                Try again
              </Button>
            ) : null}
            <Button
              kind={firstRun.error ? 'plain' : 'main'}
              disabled={busy}
              onClick={() => {
                finish('nightly');
              }}
            >
              Run it every night
            </Button>
            <Button kind="quiet" onClick={onSomethingOff}>
              Something’s off
            </Button>
          </Buttons>
        </>
      )}
      {alert}
    </>
  );
}

export function NewAgentCard({ agentId }: { agentId: string }) {
  const { state } = useView();
  const [agent, setAgent] = useState<AgentDetail | null>(null);
  useEffect(() => {
    void call('agent', { agentId }).then(setAgent, () => undefined);
  }, [agentId, state]);
  return (
    agent && (
      <AgentCard
        icon={state?.agents.find(({ id }) => id === agentId)?.icon ?? ''}
        agent={agent}
        onSave={text => {
          void call('setInstructions', { agentId, text });
        }}
      />
    )
  );
}
