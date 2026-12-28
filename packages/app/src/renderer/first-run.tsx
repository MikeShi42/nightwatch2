import {
  AgentCard,
  Button,
  Buttons,
  ProgressCard,
} from '@nightwatch/components';
import {
  jobs,
  plural,
  type Account,
  type AgentDetail,
  type AppState,
  type Job,
} from '@nightwatch/shared';
import { useEffect, useState } from 'react';
import { AgentText } from './agent-text.tsx';
import { Accounts } from './accounts.tsx';
import { ReviewItems } from './review-list.tsx';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';

/** Something the user thought of themselves. */
const own: Job = {
  id: 'own',
  title: '',
  note: '',
  intro:
    'I can do that. It can look things up on the web, and these help if it has to do with your email or your days.',
  accounts: { gmail: 'optional', calendar: 'optional' },
  connectTitle: 'Connect what it needs',
  connectNote: 'Both are optional',
};

/** The first conversation. It's written here, so it's the same every time. */
export function FirstRun({
  state,
  onSomethingOff,
}: {
  state: AppState;
  onSomethingOff: () => void;
}) {
  const { stage, firstRun, job: picked, agentId } = state.setup;
  const [details, setDetails] = useState('');
  const { busy, problem, act } = useAction();
  // Without another model, everything waits for this one.
  const downloading =
    state.download !== null && state.download.id === state.model?.id;
  const job = jobs.find(({ id }) => id === picked?.id) ?? own;
  const agent = state.agents.find(({ id }) => id === agentId);
  const name = agent?.name ?? 'Your agent';
  const uses = (Object.keys(job.accounts) as Account[]).sort(
    (x, y) =>
      Number(job.accounts[y] === 'needed') -
      Number(job.accounts[x] === 'needed'),
  );
  const needed = uses.find(id => job.accounts[id] === 'needed');
  const missing = needed && !state[needed] ? needed : undefined;
  const needs = needed === 'calendar' ? 'calendar' : 'Gmail';
  const connect = uses.length > 0 && (
    <Accounts
      state={state}
      only={uses}
      title={job.connectTitle ?? 'Connect what it needs'}
      {...(job.connectNote ? { note: job.connectNote } : {})}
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
          {jobs.map(({ id, title, note }) => (
            <button
              type="button"
              key={id}
              disabled={busy}
              onClick={() => {
                act(() => call('chooseJob', { job: id }));
              }}
            >
              <span>{title}</span>
              <small>{note}</small>
            </button>
          ))}
        </div>
        {alert}
      </>
    );
  if (stage === 'connect')
    return (
      <>
        <div className="mine">{picked?.text}</div>
        <p>{job.intro}</p>
        {job.question && (
          <label className="question">
            <strong>{job.question.ask}</strong>
            <textarea
              rows={3}
              placeholder={job.question.example}
              value={details}
              onChange={event => {
                setDetails(event.target.value);
              }}
            />
          </label>
        )}
        {connect}
        {needed && !missing && (
          <p>
            {needed === 'gmail' ? 'Gmail' : 'Your calendar'} is connected. I’ll
            set up an agent, then you can run it once and see how it does.
          </p>
        )}
        <Buttons>
          <Button
            kind={missing ? 'quiet' : 'main'}
            disabled={
              busy ||
              state.connecting !== null ||
              (job.question !== undefined && !details.trim())
            }
            onClick={() => {
              act(() => call('createFirstAgent', { details }));
            }}
          >
            {missing
              ? needed === 'gmail'
                ? 'Skip, set it up without email'
                : 'Skip, set it up without a calendar'
              : 'See the agent'}
          </Button>
          <Button
            kind="quiet"
            disabled={busy || state.connecting !== null}
            onClick={() => {
              act(() => call('pickAnother'));
            }}
          >
            Pick something else
          </Button>
        </Buttons>
        {alert}
      </>
    );

  const run = state.runs.find(each => each.agentId === agentId);
  const finish = (outcome: 'nightly' | 'wait') => {
    act(() => call('finishSetup', { outcome }));
  };
  const held = state.held.filter(each => each.agentId === agentId);
  if (!agentId) return null;
  return (
    <>
      <p>
        I made an agent called <strong>{name}</strong>. Here’s what I told it to
        do.
      </p>
      <NewAgentCard agentId={agentId} />
      {stage === 'agent' && missing && (
        <>
          <p>It needs your {needs} before it can run.</p>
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
      {stage === 'agent' && !missing && (
        <>
          <p>
            Run it once and see how it does.{' '}
            {job.id === 'inbox'
              ? 'It will go through the email that came in since yesterday, and ask you before it archives or sends anything.'
              : 'It asks you before it sends anything.'}
            {downloading && ' It can start as soon as the model is here.'}
          </p>
          <Buttons>
            <Button
              kind="main"
              disabled={busy || downloading}
              onClick={() => {
                act(() => call('runAgent', { agentId }));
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
            {name} is running. You can leave this, and I’ll tell you when it’s
            done.
          </p>
          <ProgressCard
            icon={agent?.icon ?? 'star'}
            run={run}
            onStop={() => {
              act(() => call('stop', { agentId }));
            }}
          />
        </>
      )}
      {stage === 'check' && firstRun && (
        <>
          <p>
            {firstRun.error
              ? `${name} stopped before it finished. ${firstRun.error}`
              : `${
                  firstRun.emails
                    ? `${name} went through ${plural(firstRun.emails, 'email')}.`
                    : `${name} is done.`
                } ${
                  held.some(({ action }) => action !== 'filed')
                    ? 'It needs a yes on these.'
                    : held.length
                      ? 'It has this for you.'
                      : 'Nothing in there needs you.'
                }`}
          </p>
          {!firstRun.error && !held.length && firstRun.said && (
            <AgentText text={firstRun.said} />
          )}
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
                  act(() => call('runAgent', { agentId }));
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
