import { UnstyledButton } from '@mantine/core';
import {
  Field,
  TextArea,
  SelectField,
  Button,
  Buttons,
} from '@nightwatch/components';
import { plural, type AgentDetail, type NewTime } from '@nightwatch/shared';
import { useCallback, useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import { call, useView } from './store.ts';
import { useAction } from './use-action.ts';

/** An agent's files, read again whenever anything changes. */
function useAgent(agentId: string) {
  const { state } = useView();
  const [agent, setAgent] = useState<AgentDetail | null>(null);
  const load = useCallback(() => {
    void call('agent', { agentId }).then(setAgent, () => undefined);
  }, [agentId]);
  useEffect(load, [load, state]);
  return agent;
}

function TextPage(props: {
  title: string;
  text: string;
  empty: string;
  rows: number;
  onSave: (text: string) => Promise<unknown>;
}) {
  const { title, text, empty, rows, onSave } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  return (
    <>
      {draft === null ? (
        <>
          <div className="markdown">
            {text ? <Markdown>{text}</Markdown> : <p>{empty}</p>}
          </div>
          <Buttons>
            <Button
              onClick={() => {
                setDraft(text);
              }}
            >
              Edit
            </Button>
          </Buttons>
        </>
      ) : (
        <form
          className="page-edit"
          onSubmit={event => {
            event.preventDefault();
            act(async () => {
              await onSave(draft);
              setDraft(null);
            });
          }}
        >
          <TextArea
            className="nw-editor"
            aria-label={title}
            rows={rows}
            autoFocus
            value={draft}
            onChange={event => {
              setDraft(event.target.value);
            }}
          />
          <Buttons>
            <Button kind="main" type="submit" disabled={busy}>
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
          </Buttons>
        </form>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

export function Memory({ agentId }: { agentId: string }) {
  const agent = useAgent(agentId);
  return (
    agent && (
      <TextPage
        title="Memory"
        text={agent.memory}
        empty="Nothing yet. It saves what it learns about you here."
        rows={14}
        onSave={text => call('setMemory', { agentId, text })}
      />
    )
  );
}

export function Instructions({ agentId }: { agentId: string }) {
  const agent = useAgent(agentId);
  return (
    agent && (
      <TextPage
        title="Instructions"
        text={agent.instructions}
        empty="No instructions yet."
        rows={8}
        onSave={text => call('setInstructions', { agentId, text })}
      />
    )
  );
}

/** Its name, in a field that is always there to type in. */
function Name({ agent }: { agent: AgentDetail }) {
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  const changed = draft !== null && draft.trim() !== agent.name;
  return (
    <form
      className="name-field"
      onSubmit={event => {
        event.preventDefault();
        if (!changed || !draft.trim()) return;
        act(async () => {
          await call('updateAgent', { agentId: agent.id, name: draft });
          setDraft(null);
        });
      }}
    >
      <label htmlFor="agent-name">Agent’s name</label>
      <div>
        <Field
          id="agent-name"
          maxLength={40}
          value={draft ?? agent.name}
          onChange={event => {
            setDraft(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') setDraft(null);
          }}
        />
        {changed && (
          <>
            <Button kind="main" type="submit" disabled={busy || !draft.trim()}>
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
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

/** Everything about an agent but its words, its access and its memory. */
export function General({
  agentId,
  onArchived,
}: {
  agentId: string;
  onArchived: () => void;
}) {
  const agent = useAgent(agentId);
  const [archiving, setArchiving] = useState(false);
  const { busy, problem, act } = useAction();
  const { state } = useView();
  if (!agent) return null;
  const isMain = agentId === 'main';
  const waiting =
    state?.held.filter(
      held => held.agentId === agentId && held.status === 'pending',
    ).length ?? 0;
  const archive = () => {
    act(async () => {
      await call('archiveAgent', { agentId });
      onArchived();
    });
  };
  return (
    <>
      {!isMain && <Name agent={agent} />}
      <section className="rows">
        <h2>When it runs</h2>
        <div className="setting">
          <span className="nw-grow">When you message it</span>
          <small>Right away</small>
        </div>
        {isMain && (
          <div className="setting">
            <span className="nw-grow">When your agents finish</span>
            <small>Updates your list</small>
          </div>
        )}
        {agent.times.map(({ id, when, task }) => (
          <div className="setting" key={id}>
            <span className="nw-grow">
              {when}
              <small>{task}</small>
            </span>
            <Button
              kind="quiet"
              aria-label={`Remove ${when}`}
              disabled={busy}
              onClick={() => {
                act(() => call('removeTime', { agentId, timeId: id }));
              }}
            >
              Remove
            </Button>
          </div>
        ))}
        {!isMain && <AddTime agentId={agentId} />}
      </section>
      {isMain && <ListSettings />}
      {!isMain && (
        <section className="rows">
          <h2>How it runs</h2>
          <label className="setting">
            <span className="nw-grow">On its own</span>
            <SelectField
              value={agent.paused ? 'paused' : 'runs'}
              onChange={event => {
                const paused = event.target.value === 'paused';
                act(() => call('updateAgent', { agentId, paused }));
              }}
            >
              <option value="runs">Runs at its times</option>
              <option value="paused">Paused</option>
            </SelectField>
          </label>
          <label className="setting">
            <span className="nw-grow">If your Mac is busy</span>
            <SelectField
              value={agent.whenBusy}
              onChange={event => {
                const whenBusy = event.target.value === 'run' ? 'run' : 'wait';
                act(() => call('updateAgent', { agentId, whenBusy }));
              }}
            >
              <option value="wait">Waits until it’s idle</option>
              <option value="run">Runs anyway</option>
            </SelectField>
          </label>
          <div className="setting">
            <span className="nw-grow">Lasts</span>
            <SelectField
              aria-label="Lasts"
              value={agent.until ? 'day' : 'stop'}
              onChange={event => {
                const until =
                  event.target.value === 'day' ? dayFromNow(7) : null;
                act(() => call('updateAgent', { agentId, until }));
              }}
            >
              <option value="stop">Until you archive it</option>
              <option value="day">Until a day</option>
            </SelectField>
            {agent.until && (
              <Field
                type="date"
                aria-label="Last day"
                value={agent.until}
                onChange={event => {
                  const until = event.target.value;
                  if (until) act(() => call('updateAgent', { agentId, until }));
                }}
              />
            )}
          </div>
          <div className="setting">
            <span className="nw-grow">
              {archiving ? `Archive ${agent.name}?` : 'Archive this agent'}
              <small>
                {archiving
                  ? `${waiting === 1 ? 'The item' : `The ${waiting} items`} it has waiting for you will be let go.`
                  : 'It stops and leaves the sidebar. Its chat, memory and settings are kept, so you can bring it back.'}
              </small>
            </span>
            {archiving ? (
              <>
                <Button kind="main" disabled={busy} onClick={archive}>
                  Archive
                </Button>
                <Button
                  kind="quiet"
                  onClick={() => {
                    setArchiving(false);
                  }}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                kind="quiet"
                disabled={busy}
                onClick={() => {
                  if (waiting) setArchiving(true);
                  else archive();
                }}
              >
                Archive
              </Button>
            )}
          </div>
        </section>
      )}
      <Built agent={agent} />
      {isMain && (
        <p className="nw-note">
          Main works like any other agent, except that you can’t archive it.
        </p>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** How Main keeps the list, and how often it has ideas. */
function ListSettings() {
  const { state } = useView();
  const { problem, act } = useAction();
  if (!state) return null;
  const { quietAfterDays, ideasEveryDays } = state.settings;
  const choices = (usual: number[], now: number) =>
    [...new Set([...usual, now])].sort((a, b) => a - b);
  return (
    <section className="rows">
      <h2>How it runs</h2>
      <label className="setting">
        <span className="nw-grow">
          If you don’t answer
          <small>Updates the same list, then goes quiet</small>
        </span>
        <SelectField
          value={quietAfterDays}
          onChange={event => {
            const days = Number(event.target.value);
            act(() => call('updateSettings', { quietAfterDays: days }));
          }}
        >
          {choices([1, 2, 3, 7], quietAfterDays).map(days => (
            <option key={days} value={days}>
              After {plural(days, 'day')}
            </option>
          ))}
        </SelectField>
      </label>
      <label className="setting">
        <span className="nw-grow">Ideas for new agents</span>
        <SelectField
          value={ideasEveryDays}
          onChange={event => {
            const days = Number(event.target.value);
            act(() => call('updateSettings', { ideasEveryDays: days }));
          }}
        >
          {choices([0, 1, 7, 14, 30], ideasEveryDays).map(days => (
            <option key={days} value={days}>
              {days === 0
                ? 'None'
                : days === 1
                  ? 'One a day at most'
                  : days === 7
                    ? 'One a week at most'
                    : `One every ${days} days at most`}
            </option>
          ))}
        </SelectField>
      </label>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

/** What the agent has built for itself, down to the code. */
function Built({ agent }: { agent: AgentDetail }) {
  const [open, setOpen] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  if (!agent.built.length) return null;
  const agentId = agent.id;
  return (
    <section className="rows">
      <h2>Tools it built</h2>
      {agent.built.map(({ kind, name, title, about, code, ...rest }) => (
        <div key={name} role="group" aria-label={title}>
          <UnstyledButton
            type="button"
            className="setting built"
            aria-expanded={open === name}
            onClick={() => {
              setOpen(open === name ? null : name);
            }}
          >
            <span className="nw-grow">
              {title}
              {rest.error && <small>Didn’t work the last time</small>}
            </span>
            <small>
              {kind === 'component' ? 'for its pages, ' : ''}used{' '}
              {plural(rest.uses, 'time')}
            </small>
          </UnstyledButton>
          {open === name && (
            <div className="built-more">
              <p>{about}</p>
              {rest.error && <p className="nw-problem">{rest.error}</p>}
              <pre>{code}</pre>
              <Buttons>
                {rest.versions
                  .filter(({ current }) => !current)
                  .slice(0, 3)
                  .map(({ id, at }) => (
                    <Button
                      key={id}
                      disabled={busy}
                      onClick={() => {
                        act(() =>
                          call('restoreBuilt', { agentId, versionId: id }),
                        );
                      }}
                    >
                      Go back to{' '}
                      {new Date(at).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </Button>
                  ))}
                <Button
                  kind="quiet"
                  disabled={busy}
                  onClick={() => {
                    act(() => call('removeBuilt', { agentId, kind, name }));
                  }}
                >
                  Remove
                </Button>
              </Buttons>
            </div>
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

const two = (n: number) => String(n).padStart(2, '0');
function dayFromNow(days: number): string {
  // The page's own clock. It only fills in a date the user can change.
  const day = new Date();
  day.setDate(day.getDate() + days);
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

const repeats = {
  nightly: 'Every night',
  daily: 'Every day',
  weekdays: 'Every weekday',
  once: 'Once',
};
type Repeat = keyof typeof repeats;

function AddTime({ agentId }: { agentId: string }) {
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>('nightly');
  const [time, setTime] = useState('16:00');
  const [date, setDate] = useState(() => dayFromNow(1));
  const [exact, setExact] = useState(false);
  const [task, setTask] = useState('');
  const { busy, problem, act } = useAction();
  if (!open)
    return (
      <div className="setting">
        <UnstyledButton
          type="button"
          className="add"
          onClick={() => {
            setOpen(true);
          }}
        >
          Add a time
        </UnstyledButton>
      </div>
    );
  const chosen = (): NewTime => {
    const work = { task: task.trim() || 'Do the work in your instructions' };
    if (repeat === 'nightly')
      return { ...work, kind: 'nightly', before: '06:00' };
    if (repeat === 'once') return { ...work, kind: 'once', date, time, exact };
    return {
      ...work,
      kind: 'daily',
      time,
      exact,
      ...(repeat === 'weekdays' ? { days: [1, 2, 3, 4, 5] } : {}),
    };
  };
  return (
    <form
      className="add-time"
      aria-label="Add a time"
      onSubmit={event => {
        event.preventDefault();
        act(async () => {
          await call('addTime', { agentId, time: chosen() });
          setOpen(false);
          setTask('');
        });
      }}
    >
      <div>
        <SelectField
          aria-label="How often"
          value={repeat}
          autoFocus
          onChange={event => {
            setRepeat(event.target.value as Repeat);
          }}
        >
          {Object.entries(repeats).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </SelectField>
        {repeat === 'nightly' ? (
          <small>Any time before 6 am</small>
        ) : (
          <>
            {repeat === 'once' && (
              <Field
                type="date"
                aria-label="Day"
                required
                value={date}
                onChange={event => {
                  setDate(event.target.value);
                }}
              />
            )}
            <SelectField
              aria-label="Around or exactly"
              value={exact ? 'at' : 'around'}
              onChange={event => {
                setExact(event.target.value === 'at');
              }}
            >
              <option value="around">around</option>
              <option value="at">exactly at</option>
            </SelectField>
            <Field
              type="time"
              aria-label="Time"
              required
              value={time}
              onChange={event => {
                setTime(event.target.value);
              }}
            />
          </>
        )}
      </div>
      <Field
        aria-label="What to do"
        placeholder="What to do then, if it’s something special"
        value={task}
        maxLength={200}
        onChange={event => {
          setTask(event.target.value);
        }}
      />
      {exact && repeat !== 'nightly' && (
        <small>Starts even while you’re using your Mac or on battery.</small>
      )}
      <Buttons>
        <Button kind="main" type="submit" disabled={busy}>
          Add
        </Button>
        <Button
          kind="quiet"
          onClick={() => {
            setOpen(false);
          }}
        >
          Cancel
        </Button>
      </Buttons>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

export function NewAgent({
  onMade,
  onCancel,
}: {
  onMade: (agentId: string) => void;
  onCancel: () => void;
}) {
  const [job, setJob] = useState('');
  const { busy, problem, act } = useAction();
  return (
    <form
      className="new-agent"
      onSubmit={event => {
        event.preventDefault();
        if (job.trim())
          act(async () => {
            onMade((await call('createAgent', { job })).agentId);
          });
      }}
    >
      <label htmlFor="job">What should it take care of?</label>
      <Field
        id="job"
        value={job}
        placeholder="Watch for new job openings"
        autoFocus
        onChange={event => {
          setJob(event.target.value);
        }}
      />
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
      <Buttons>
        <Button kind="main" type="submit" disabled={busy || !job.trim()}>
          Create agent
        </Button>
        <Button kind="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </Buttons>
    </form>
  );
}
