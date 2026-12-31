import {
  TextField,
  Menu,
  Button,
  Buttons,
  Chevron,
  Switch,
} from '@nightwatch/components';
import {
  MOST_NAME,
  plural,
  type AgentDetail,
  type NewTime,
} from '@nightwatch/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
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

/** Return to a button when the form that replaced it is closed. */
function useReturnFocus() {
  const returning = useRef(false);
  const trigger = useCallback((button: HTMLButtonElement | null) => {
    if (button && returning.current) {
      returning.current = false;
      button.focus();
    }
  }, []);
  const focusOnReturn = () => {
    returning.current = true;
  };
  return { focusOnReturn, trigger };
}

function TextPage(props: {
  title: string;
  /** What these words are for. */
  about: string;
  text: string;
  empty: { title: string; about: string };
  className?: string;
  rows: number;
  onSave: (text: string) => Promise<unknown>;
}) {
  const { title, about, text, empty, className, rows, onSave } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  const { focusOnReturn, trigger } = useReturnFocus();
  const close = () => {
    focusOnReturn();
    setDraft(null);
  };
  return (
    <section className={`text-page${className ? ` ${className}` : ''}`}>
      <div className="text-page-head">
        <div className="nw-grow">
          <h2>{title}</h2>
          <small>{about}</small>
        </div>
        {draft === null && (
          <Button
            ref={trigger}
            onClick={() => {
              setDraft(text);
            }}
          >
            Edit
          </Button>
        )}
      </div>
      {draft === null ? (
        text ? (
          <div className="text-page-body markdown">
            <Markdown>{text}</Markdown>
          </div>
        ) : (
          <div className="text-page-body text-page-empty">
            <strong>{empty.title}</strong>
            <p>{empty.about}</p>
          </div>
        )
      ) : (
        <form
          className="page-edit"
          onKeyDown={event => {
            if (event.key === 'Escape' && !busy) close();
          }}
          onSubmit={event => {
            event.preventDefault();
            if (busy) return;
            act(async () => {
              await onSave(draft);
              close();
            });
          }}
        >
          <TextField.Area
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
            <Button kind="quiet" disabled={busy} onClick={close}>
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
    </section>
  );
}

export function Memory({ agentId }: { agentId: string }) {
  const agent = useAgent(agentId);
  return (
    agent && (
      <TextPage
        title="Memory"
        className="memory-page"
        about={`What ${agent.name} has learned from working with you. It uses this every time it works.`}
        text={agent.memory}
        empty={{
          title: 'Nothing yet',
          about: `${agent.name} saves what it learns about you here. You can also add something yourself.`,
        }}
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
        about={`What ${agent.name} does, and how you want it done.`}
        text={agent.instructions}
        empty={{
          title: 'No instructions yet',
          about: `Say what ${agent.name} should do, what to leave alone, and when to check with you.`,
        }}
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
  const input = useRef<HTMLInputElement>(null);
  const finish = () => {
    setDraft(null);
    input.current?.focus();
  };
  const changed = draft !== null && draft.trim() !== agent.name;
  return (
    <form
      className="name-field"
      onSubmit={event => {
        event.preventDefault();
        if (busy || !changed || !draft.trim()) return;
        act(async () => {
          await call('updateAgent', { agentId: agent.id, name: draft });
          finish();
        });
      }}
    >
      <label htmlFor="agent-name">Agent’s name</label>
      <div>
        <TextField
          ref={input}
          id="agent-name"
          maxLength={MOST_NAME}
          value={draft ?? agent.name}
          onChange={event => {
            setDraft(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape' && !busy) finish();
          }}
        />
        {changed && (
          <>
            <Button kind="main" type="submit" disabled={busy || !draft.trim()}>
              Save
            </Button>
            <Button kind="quiet" disabled={busy} onClick={finish}>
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
  const addTimeButton = useRef<HTMLButtonElement>(null);
  const archiveButton = useRef<HTMLButtonElement>(null);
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
        <p className="settings-note">
          Message it any time and it answers right away.
        </p>
        {isMain && (
          <div className="setting">
            <span className="nw-grow">When your agents finish</span>
            <small>Updates your list</small>
          </div>
        )}
        {!isMain && (
          <div className="setting">
            <span className="nw-grow">
              Scheduled runs
              <small id="schedule-status">
                {agent.paused
                  ? 'Paused. Its times are kept'
                  : 'It starts at the times below'}
              </small>
            </span>
            <Switch
              aria-label="Scheduled runs"
              aria-describedby="schedule-status"
              checked={!agent.paused}
              aria-disabled={busy}
              onClick={() => {
                if (!busy)
                  act(() =>
                    call('updateAgent', { agentId, paused: !agent.paused }),
                  );
              }}
            />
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
              aria-disabled={busy}
              onClick={({ currentTarget }) => {
                if (busy) return;
                act(async () => {
                  await call('removeTime', { agentId, timeId: id });
                  if (
                    document.activeElement === currentTarget ||
                    (!currentTarget.isConnected &&
                      document.activeElement === document.body)
                  )
                    addTimeButton.current?.focus();
                });
              }}
            >
              Remove
            </Button>
          </div>
        ))}
        {!isMain && <AddTime agentId={agentId} buttonRef={addTimeButton} />}
      </section>
      {isMain && <ListSettings />}
      {!isMain && (
        <section className="rows">
          <h2>How it runs</h2>
          <div className="setting">
            <span className="nw-grow">If your Mac is busy</span>
            <Menu
              aria-label="If your Mac is busy"
              value={agent.whenBusy}
              onChange={event => {
                const whenBusy = event.target.value === 'run' ? 'run' : 'wait';
                act(() => call('updateAgent', { agentId, whenBusy }));
              }}
            >
              <option value="wait">Waits until it’s idle</option>
              <option value="run">Runs anyway</option>
            </Menu>
          </div>
          <div className="setting">
            <span className="nw-grow">Lasts</span>
            <div className="setting-controls">
              <Menu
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
              </Menu>
              {agent.until && (
                <TextField
                  type="date"
                  aria-label="Last day"
                  value={agent.until}
                  onChange={event => {
                    const until = event.target.value;
                    if (until)
                      act(() => call('updateAgent', { agentId, until }));
                  }}
                />
              )}
            </div>
          </div>
        </section>
      )}
      {!isMain && (
        <section
          className="setting archive-agent"
          aria-labelledby="archive-agent-title"
        >
          <div className="nw-grow">
            <h2 id="archive-agent-title">
              {archiving ? `Archive ${agent.name}?` : 'Archive this agent'}
            </h2>
            <small
              id="archive-agent-note"
              role={archiving ? 'status' : undefined}
            >
              {archiving
                ? `${waiting === 1 ? 'The item' : `The ${waiting} items`} it has waiting for you will be let go.`
                : 'It stops and leaves the sidebar. Its chat, memory and settings are kept, so you can bring it back.'}
            </small>
          </div>
          <Buttons>
            <Button
              kind={archiving ? 'main' : 'plain'}
              aria-disabled={busy}
              aria-describedby="archive-agent-note"
              ref={archiveButton}
              onClick={() => {
                if (busy) return;
                if (!archiving && waiting) setArchiving(true);
                else archive();
              }}
            >
              Archive
            </Button>
            {archiving && (
              <Button
                disabled={busy}
                onClick={() => {
                  setArchiving(false);
                  archiveButton.current?.focus();
                }}
              >
                Cancel
              </Button>
            )}
          </Buttons>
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
      <div className="setting">
        <span className="nw-grow">
          If you don’t answer
          <small>Updates the same list, then goes quiet</small>
        </span>
        <Menu
          aria-label="If you don’t answer"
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
        </Menu>
      </div>
      <div className="setting">
        <span className="nw-grow">Ideas for new agents</span>
        <Menu
          aria-label="Ideas for new agents"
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
        </Menu>
      </div>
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
          <div className="built">
            <Button
              className="nw-accordion"
              aria-expanded={open === name}
              onClick={() => {
                setOpen(open === name ? null : name);
              }}
            >
              <Chevron open={open === name} />
              {title}
            </Button>
            <small className="nw-grow">
              {rest.error && 'Didn’t work the last time'}
            </small>
            <small>
              {kind === 'component' ? 'for its pages, ' : ''}used{' '}
              {plural(rest.uses, 'time')}
            </small>
          </div>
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

function AddTime({
  agentId,
  buttonRef,
}: {
  agentId: string;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>('nightly');
  const [time, setTime] = useState('16:00');
  const [date, setDate] = useState(() => dayFromNow(1));
  const [exact, setExact] = useState(false);
  const [task, setTask] = useState('');
  const { busy, problem, act } = useAction();
  const { focusOnReturn, trigger } = useReturnFocus();
  const close = () => {
    focusOnReturn();
    setOpen(false);
  };
  if (!open)
    return (
      <div className="add-time-start">
        <Button
          ref={button => {
            buttonRef.current = button;
            trigger(button);
          }}
          onClick={() => {
            setOpen(true);
          }}
        >
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
            <path
              d="M5.5 1v9M1 5.5h9"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          Add a time
        </Button>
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
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) close();
      }}
      onSubmit={event => {
        event.preventDefault();
        if (busy) return;
        act(async () => {
          await call('addTime', { agentId, time: chosen() });
          close();
          setTask('');
        });
      }}
    >
      <div className="add-time-fields">
        <Menu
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
        </Menu>
        {repeat === 'nightly' ? (
          <small>Any time before 6 am</small>
        ) : (
          <>
            {repeat === 'once' && (
              <TextField
                type="date"
                aria-label="Day"
                required
                value={date}
                onChange={event => {
                  setDate(event.target.value);
                }}
              />
            )}
            <div className="add-time-clock">
              <Menu
                aria-label="Around or exactly"
                value={exact ? 'at' : 'around'}
                onChange={event => {
                  setExact(event.target.value === 'at');
                }}
              >
                <option value="around">around</option>
                <option value="at">exactly at</option>
              </Menu>
              <TextField
                type="time"
                aria-label="Time"
                required
                value={time}
                onChange={event => {
                  setTime(event.target.value);
                }}
              />
            </div>
          </>
        )}
      </div>
      <TextField
        aria-label="What to do"
        placeholder="What to do then, if it’s something special"
        value={task}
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
        <Button kind="quiet" disabled={busy} onClick={close}>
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
      <TextField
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
