import { UnstyledButton } from '@mantine/core';
import {
  TextArea,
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
  type HeldAction,
  type Job,
} from '@nightwatch/shared';
import {
  Fragment,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { AgentText } from './agent-text.tsx';
import { Accounts } from './accounts.tsx';
import { MoreConnections } from './connections.tsx';
import { OpenAgent } from './open-agent.ts';
import { inSections, ReviewItems } from './review-list.tsx';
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

const Mine = ({ children }: { children: ReactNode }) => (
  <div className="mine">{children}</div>
);

/**
 * The first conversation. It's written here, so it's the same every time.
 * Like any conversation it only grows: what was said stays, and only the
 * buttons that were answered go.
 */
export function Setup({
  state,
  items,
}: {
  state: AppState;
  /** What the first run found, while it's this conversation's to show. */
  items: HeldAction[];
}) {
  const {
    stage,
    firstRun,
    job: picked,
    earlier,
    agentId,
    details,
    choice,
  } = state.setup;
  const { busy, problem, act } = useAction();
  const openAgent = useContext(OpenAgent);
  const job = jobs.find(({ id }) => id === picked?.id) ?? own;
  const agent = state.agents.find(({ id }) => id === agentId);
  const name = agent?.name ?? 'Your agent';
  const run = state.runs.find(each => each.agentId === agentId);
  const missing = missingFor(job, state);
  // Without another model, everything waits for this one.
  const downloading =
    state.download !== null && state.download.id === state.model?.id;
  const start = () => {
    if (agentId) act(() => call('runAgent', { agentId }));
  };
  const wait = (label: string) => (
    <Button
      kind={missing ? 'quiet' : 'plain'}
      disabled={busy}
      onClick={() => {
        act(() => call('finishSetup'));
      }}
    >
      {label}
    </Button>
  );
  return (
    <>
      <div className="welcome">
        <p className="hello">Hi, I’m Main.</p>
        <p>
          I set up agents that work while you’re away, then bring you a short
          list of what needs you. They ask before doing anything you can’t undo.
        </p>
        <p>
          <strong>What should we start with?</strong>
        </p>
      </div>
      {earlier.map((before, at) => {
        const about = jobs.find(({ id }) => id === before.id) ?? own;
        return (
          <Fragment key={at}>
            <Mine>{before.text}</Mine>
            <p>{about.intro}</p>
            <Mine>Pick something else</Mine>
            <p>
              Sure. <strong>What should we start with instead?</strong>
            </p>
          </Fragment>
        );
      })}
      {stage === 'job' && (
        <div className="jobs">
          {jobs.map(({ id, title, note }) => (
            <UnstyledButton
              type="button"
              key={id}
              disabled={busy}
              onClick={() => {
                act(() => call('chooseJob', { job: id }));
              }}
            >
              <span>{title}</span>
              <small>{note}</small>
            </UnstyledButton>
          ))}
        </div>
      )}
      {stage !== 'job' && picked && (
        <>
          <Mine>{picked.text}</Mine>
          <p>{job.intro}</p>
          <ConnectStep
            key={picked.id}
            job={job}
            state={state}
            active={stage === 'connect'}
          />
        </>
      )}
      {agentId && agent && (
        <>
          {details && <Mine>{details}</Mine>}
          <p>
            I made an agent called{' '}
            <UnstyledButton
              type="button"
              className="agent-link"
              onClick={() => {
                openAgent(agentId);
              }}
            >
              {name}
            </UnstyledButton>
            . Here’s what I told it to do.
          </p>
          <NewAgentCard
            agentId={agentId}
            onOpen={() => {
              openAgent(agentId);
            }}
          />
          {missing && !choice ? (
            <>
              <p>
                It needs your {missing === 'gmail' ? 'Gmail' : 'calendar'}{' '}
                before it can run. You can connect it above.
              </p>
              <Buttons>{wait('Later')}</Buttons>
            </>
          ) : (
            <p>
              Run it once and see how it does.{' '}
              {job.id === 'inbox'
                ? 'It will go through the email that came in since yesterday, and ask you before it archives or sends anything.'
                : 'It asks you before it sends anything.'}
              {downloading && ' It can start as soon as the model is here.'}
            </p>
          )}
          {stage === 'agent' && !missing && !choice && (
            <Buttons>
              <Button
                kind="main"
                disabled={busy || downloading}
                onClick={start}
              >
                Run it once
              </Button>
              {wait('Wait for tonight')}
            </Buttons>
          )}
          {choice && (
            <Mine>{choice === 'run' ? 'Run it once' : 'Wait for tonight'}</Mine>
          )}
          {stage === 'running' && run && (
            <>
              <p>
                {name} is running. You can leave this, and I’ll tell you when
                it’s done.
              </p>
              <ProgressCard
                icon={agent.icon}
                run={run}
                onOpen={() => {
                  openAgent(agentId);
                }}
                onStop={() => {
                  act(() => call('stop', { agentId }));
                }}
              />
            </>
          )}
          {firstRun && (
            <>
              <p>
                {firstRun.error
                  ? `${name} stopped before it finished. ${firstRun.error}`
                  : `${
                      firstRun.emails
                        ? `${name} went through ${plural(firstRun.emails, 'email')}.`
                        : `${name} is done.`
                    } ${items.length ? 'Here’s what it has for you.' : ''}`}
              </p>
              {!items.length && firstRun.said && (
                <AgentText text={firstRun.said} />
              )}
              {items.length > 0 && (
                <ReviewItems
                  list="found"
                  sections={inSections(items, state)}
                  state={state}
                />
              )}
              {firstRun.error && stage === 'agent' ? (
                <Buttons>
                  <Button kind="main" disabled={busy} onClick={start}>
                    Try again
                  </Button>
                  {wait('Wait for tonight')}
                </Buttons>
              ) : (
                stage === 'done' && (
                  <p>
                    From now on {name} does this every night, while you’re not
                    using your Mac, and I’ll have a short list for you in the
                    morning. Leave your Mac plugged in with the lid open. If
                    something’s off, tell me or {name}.
                  </p>
                )
              )}
            </>
          )}
        </>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

const missingFor = ({ accounts }: Job, state: AppState) =>
  (Object.keys(accounts) as Account[]).find(
    id => accounts[id] === 'needed' && !state[id],
  );

/** What the agent can use, and the way on. It stays once it's answered. */
function ConnectStep({
  job,
  state,
  active,
}: {
  job: Job;
  state: AppState;
  active: boolean;
}) {
  const [details, setDetails] = useState('');
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const { busy, problem, act } = useAction();
  const uses = (Object.keys(job.accounts) as Account[]).sort(
    (x, y) =>
      Number(job.accounts[y] === 'needed') -
      Number(job.accounts[x] === 'needed'),
  );
  const there = [
    ...(['gmail', 'calendar'] as const).filter(
      id => state[id] && !uses.includes(id),
    ),
    ...state.servers.map(({ id }) => id),
  ];
  // Something connected right here is meant for this agent.
  const [before] = useState(there);
  const also = there.filter(id => picks[id] ?? !before.includes(id));
  const missing = missingFor(job, state);
  const waiting = busy || state.connecting !== null;
  return (
    <>
      {job.question &&
        (active ? (
          <label className="question">
            <strong>{job.question.ask}</strong>
            <TextArea
              rows={3}
              placeholder={job.question.example}
              value={details}
              onChange={event => {
                setDetails(event.target.value);
              }}
            />
          </label>
        ) : (
          <p>
            <strong>{job.question.ask}</strong>
          </p>
        ))}
      {(active || uses.length > 0) && (
        <Accounts
          state={state}
          only={uses}
          title={
            job.connectTitle ??
            (uses.length ? 'Connect what it needs' : 'It can use the web')
          }
          {...(job.connectNote
            ? { note: job.connectNote }
            : uses.length
              ? {}
              : { note: 'Nothing else is needed' })}
        >
          {active && (
            <>
              <MoreConnections
                state={state}
                besides={uses}
                picked={also}
                onPick={(id, on) => {
                  setPicks({ ...picks, [id]: on });
                }}
              />
              <Buttons>
                <Button
                  kind={missing ? 'quiet' : 'main'}
                  disabled={
                    waiting || (job.question !== undefined && !details.trim())
                  }
                  onClick={() => {
                    act(() => call('createFirstAgent', { details, also }));
                  }}
                >
                  {missing
                    ? missing === 'gmail'
                      ? 'Skip, set it up without email'
                      : 'Skip, set it up without a calendar'
                    : 'Continue'}
                </Button>
                <Button
                  kind="quiet"
                  disabled={waiting}
                  onClick={() => {
                    act(() => call('pickAnother'));
                  }}
                >
                  Pick something else
                </Button>
              </Buttons>
              {problem && (
                <p className="nw-problem" role="alert">
                  {problem}
                </p>
              )}
            </>
          )}
        </Accounts>
      )}
    </>
  );
}

export function NewAgentCard({
  agentId,
  onOpen,
}: {
  agentId: string;
  /** Goes to its chat, when this isn't it. */
  onOpen?: () => void;
}) {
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
        onOpen={onOpen}
        onSave={text => {
          void call('setInstructions', { agentId, text });
        }}
      />
    )
  );
}
