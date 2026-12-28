import {
  AgentIcon,
  ArrowUp,
  Button,
  Buttons,
  Card,
  Chevron,
  ProgressCard,
  Well,
} from '@nightwatch/components';
import {
  formatTokens,
  needsYouTitle,
  plural,
  type AppState,
  type ChatEntry,
  type HeldAction,
} from '@nightwatch/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Instructions, Memory } from './agent-pages.tsx';
import { Permissions } from './permissions.tsx';
import { FirstRun, NewAgentCard } from './first-run.tsx';
import { KeyHints, ReviewItems } from './review-list.tsx';
import { call, useConversation } from './store.ts';
import { useAction } from './use-action.ts';

const none: ChatEntry[] = [];
export type Tab = 'chat' | 'instructions' | 'permissions' | 'memory';
type Work = Extract<ChatEntry, { kind: 'work' }>;

/** A list made overnight is for the morning. One made by day is just a list. */
function listName(createdAt: number): string {
  const hour = new Date(createdAt).getHours();
  return hour >= 20 || hour < 12 ? 'This morning’s list' : 'Your list';
}

/** What needs the user, in Main's order, with what they already answered. */
function listItems(state: AppState): HeldAction[] {
  const topics = state.list?.topics ?? [];
  const place = (held: HeldAction) => {
    const at = topics.indexOf(held.topic);
    return at === -1 ? topics.length : at;
  };
  const since = state.list?.createdAt ?? 0;
  return state.held
    .filter(
      held =>
        held.status === 'pending' ||
        held.status === 'executing' ||
        (held.status !== 'expired' && (held.decidedAt ?? 0) >= since),
    )
    .sort((a, b) => place(a) - place(b));
}

export function Chat({
  agentId,
  state,
  tab,
  onTab,
  onSettings,
}: {
  agentId: string;
  tab: Tab;
  onTab: (tab: Tab) => void;
  state: AppState;
  onSettings: () => void;
}) {
  const conversation = useConversation(agentId);
  const isMain = agentId === 'main';
  const settingUp = state.setup.stage !== 'done';
  const input = useRef<HTMLTextAreaElement>(null);
  const entries = conversation?.entries ?? none;
  const name = state.agents.find(({ id }) => id === agentId)?.name ?? 'Main';
  const run = state.runs.find(current => current.agentId === agentId);
  const early = ['job', 'connect'].includes(state.setup.stage);
  const own = state.held.filter(
    held => held.agentId === agentId && held.status === 'pending',
  );
  const busy = conversation?.busy ?? false;

  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const talked = entries.some(({ kind }) => kind === 'user');
  useLayoutEffect(() => {
    // Follow a conversation as it grows, but start a new list at its top.
    if (atEnd.current && (talked || settingUp) && scroller.current)
      scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [entries, talked, settingUp, state.setup.stage]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== '/' || target.closest('input, textarea, select'))
        return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  }, []);

  return (
    <>
      <div
        className="scroll"
        ref={scroller}
        onScroll={({ currentTarget: at }) => {
          atEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40;
        }}
      >
        <div className="column">
          {tab === 'instructions' && (
            <Instructions
              agentId={agentId}
              onRemoved={() => {
                onTab('chat');
              }}
            />
          )}
          {tab === 'permissions' && (
            <Permissions agentId={agentId} name={name} />
          )}
          {tab === 'memory' && <Memory agentId={agentId} />}
          {tab === 'chat' && (
            <>
              {isMain && !settingUp && <Problems state={state} />}
              {isMain && settingUp && (
                <FirstRun
                  state={state}
                  onSomethingOff={() => {
                    input.current?.focus();
                  }}
                />
              )}
              {isMain && !settingUp ? (
                <MainEntries entries={entries} state={state} />
              ) : (
                entries.map(entry => (
                  <Entry key={entry.id} entry={entry} active={busy} />
                ))
              )}
              {!isMain && entries.length === 0 && !run && (
                <EmptyAgent agentId={agentId} name={name} />
              )}
              {!isMain && run && (
                <ProgressCard
                  icon={
                    state.agents.find(({ id }) => id === agentId)?.icon ?? ''
                  }
                  run={run}
                  onStop={() => void call('stop', { agentId })}
                />
              )}
              {!isMain && own.length > 0 && !settingUp && (
                <section className="needs">
                  <h2>Needs you</h2>
                  <ReviewItems items={own} state={state} />
                </section>
              )}
              {busy && !run && (
                <div className="thinking" role="status">
                  Thinking
                  {conversation && conversation.tokens > 0 && (
                    <span className="nw-number">
                      , {formatTokens(conversation.tokens)} tokens in this chat
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <Composer
        inputRef={input}
        agentId={agentId}
        busy={busy}
        disabled={isMain && early}
        placeholder={
          isMain && settingUp && !early
            ? 'Tell me what to change'
            : tab === 'instructions'
              ? `Tell ${name} what to change`
              : tab === 'permissions'
                ? `Tell ${name} what it can do`
                : tab === 'memory'
                  ? `Tell ${name} what to fix, add or forget`
                  : `Message ${name}`
        }
        onSent={() => {
          onTab('chat');
        }}
        model={state.model?.label ?? ''}
        onModel={settingUp ? undefined : onSettings}
      />
    </>
  );
}

/** A new agent offers a test run, so the first real one holds no surprises. */
function EmptyAgent({ agentId, name }: { agentId: string; name: string }) {
  const { busy, problem, act } = useAction();
  return (
    <>
      <p>
        <strong>{name}</strong> is ready. Here’s what it will do.
      </p>
      <NewAgentCard agentId={agentId} />
      <p>Run it once and see how it does, or tell it more first.</p>
      <Buttons>
        <Button
          kind="main"
          disabled={busy}
          onClick={() => {
            act(() => call('runAgent', { agentId }));
          }}
        >
          Run it once
        </Button>
      </Buttons>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function MainEntries({
  entries,
  state,
}: {
  entries: ChatEntry[];
  state: AppState;
}) {
  const listId = state.list?.id;
  const at = entries.findIndex(
    entry => entry.kind === 'list' && entry.listId === listId,
  );
  const items = listItems(state);
  const before = at === -1 ? entries : entries.slice(0, at);
  const after = at === -1 ? [] : entries.slice(at + 1);
  // The work that made the list reads better under it than above its title.
  const maker = before.at(-1)?.kind === 'work' ? before.at(-1) : undefined;
  const talkedSince = after.some(({ kind }) => kind === 'user');
  const list = (
    <TodaysList items={items} state={state} folded={talkedSince} key={listId} />
  );
  const draw = (entry: ChatEntry) => (
    <Entry key={entry.id} entry={entry} active={false} />
  );
  // Yesterday's chat stays, out of the way of this morning's list.
  const earlier = maker && at !== -1 ? before.slice(0, -1) : before;
  return (
    <>
      {at !== -1 && earlier.length > 0 ? (
        <Earlier count={earlier.length}>{earlier.map(draw)}</Earlier>
      ) : null}
      {state.missed && <Missed state={state} />}
      {at !== -1 || state.list || items.length || !entries.length
        ? !state.missed || items.length > 0
          ? list
          : null
        : null}
      {at !== -1 && maker && draw(maker)}
      {(at === -1 ? earlier : after).map(draw)}
    </>
  );
}

/** Something is broken, and work can't go on until it's sorted out. */
function Problems({ state }: { state: AppState }) {
  return state.problems.map(({ id, title, detail }) => (
    <Card key={id} icon="star" title={title} note={detail} />
  ));
}

function Earlier({
  count,
  children,
}: {
  count: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="earlier">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        Earlier, {plural(count, 'message')} <Chevron open={open} />
      </button>
      {open && children}
    </div>
  );
}

function TodaysList({
  items,
  state,
  folded,
}: {
  items: HeldAction[];
  state: AppState;
  folded: boolean;
}) {
  const [open, setOpen] = useState(true);
  const left = items.filter(({ status }) => status === 'pending').length;
  if (folded)
    return (
      <div className="folded">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <strong>{listName(state.list?.createdAt ?? 0)}</strong>
          <span>
            {items.length - left} done, {left} left
          </span>
          <Chevron open={open} />
        </button>
        {open && left > 0 && (
          <ReviewItems
            items={items.filter(({ status }) => status === 'pending')}
            state={state}
            closed
          />
        )}
      </div>
    );
  const running = state.runs[0];
  return (
    <>
      <div className="list-head">
        <h1>
          {items.length || state.list
            ? items.length === left || left === 0
              ? items.length
                ? needsYouTitle(left)
                : 'Nothing needs you'
              : needsYouTitle(left)
            : 'All set for tonight'}
        </h1>
        <p>
          {state.list?.summary ??
            'Your agents run tonight. Leave your Mac plugged in with the lid open. The screen can be off.'}
        </p>
      </div>
      {items.length > 0 && (
        <section className="needs">
          <h2>Needs you</h2>
          <ReviewItems items={items} state={state} />
        </section>
      )}
      {left > 0 && <KeyHints />}
      {running && !state.missed && (
        <ProgressCard
          icon={
            state.agents.find(({ id }) => id === running.agentId)?.icon ?? ''
          }
          run={running}
          onStop={() => void call('stop', { agentId: running.agentId })}
        />
      )}
    </>
  );
}

function Missed({ state }: { state: AppState }) {
  const { busy, problem, act } = useAction();
  const { missed } = state;
  if (!missed) return null;
  const run = state.runs[0];
  const answer = (choice: 'run' | 'wait') => {
    act(() => call('answerMissedNight', { answer: choice }));
  };
  return (
    <>
      <div className="list-head">
        <h1>Nothing ran last night</h1>
        <p>{missed.reason}</p>
      </div>
      {run ? (
        <ProgressCard
          icon={state.agents.find(({ id }) => id === run.agentId)?.icon ?? ''}
          run={run}
          onStop={() => void call('stop', { agentId: run.agentId })}
        />
      ) : missed.answer === 'wait' ? (
        <>
          <p>OK. It’s all set for tonight.</p>
          <button
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => {
              answer('run');
            }}
          >
            Run it now after all
          </button>
        </>
      ) : (
        <Card
          icon="star"
          title="Run last night’s work now?"
          note="You can keep using your Mac while it runs"
        >
          <Well>
            {missed.tasks.map(({ agentId, title, detail }) => (
              <div className="task" key={`${agentId}-${title}`}>
                <AgentIcon
                  icon={
                    state.agents.find(({ id }) => id === agentId)?.icon ?? ''
                  }
                />
                <span className="nw-grow">{title}</span>
                <span className="nw-muted">{detail}</span>
              </div>
            ))}
          </Well>
          <Buttons>
            <Button
              kind="main"
              disabled={busy}
              onClick={() => {
                answer('run');
              }}
            >
              Run now
            </Button>
            <Button
              kind="quiet"
              disabled={busy}
              onClick={() => {
                answer('wait');
              }}
            >
              Wait for tonight
            </Button>
          </Buttons>
        </Card>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
      <p>
        For tonight, leave your Mac plugged in with the lid open. The screen can
        be off.
      </p>
    </>
  );
}

function Entry({ entry, active }: { entry: ChatEntry; active: boolean }) {
  switch (entry.kind) {
    case 'user':
      return <div className="mine">{entry.text}</div>;
    case 'agent':
      return (
        <div className="markdown">
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ href, children }) => (
                <a href={href} title={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ),
              // A picture's address can carry private text out, so none load.
              img: ({ alt }) => <span>{alt}</span>,
            }}
          >
            {entry.text}
          </Markdown>
        </div>
      );
    case 'work':
      return <WorkLog work={entry} active={active} />;
    case 'note':
      return <div className="cause">{entry.text}</div>;
    case 'error':
      return (
        <p className="nw-problem" role="alert">
          {entry.text}
        </p>
      );
    case 'list':
      return null;
  }
}

function lasted(work: Work): string {
  const seconds = Math.round(((work.endedAt ?? 0) - work.startedAt) / 1000);
  if (seconds < 60) return plural(Math.max(seconds, 1), 'second');
  return plural(Math.round(seconds / 60), 'minute');
}

/** Everything an agent did, one line at a time, down to the exact call. */
function WorkLog({ work, active }: { work: Work; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const facts = [
    work.endedAt && !active ? `Worked ${lasted(work)}` : 'Working',
    plural(work.steps.length, 'step'),
    work.tokens ? `${formatTokens(work.tokens)} tokens` : '',
  ].filter(Boolean);
  return (
    <div className="work">
      {work.cause && <div className="cause">{work.cause}</div>}
      <button
        type="button"
        className="work-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {facts.join(', ')}
        <Chevron open={open} />
      </button>
      {open && (
        <div className="steps">
          {work.steps.map(({ id, title, note, detail, failed }) => (
            <div key={id}>
              <button
                type="button"
                aria-expanded={step === id}
                onClick={() => {
                  setStep(step === id ? null : id);
                }}
              >
                <span className="nw-grow">{title}</span>
                <span className={failed ? 'nw-problem' : 'nw-muted'}>
                  {note}
                </span>
                <Chevron open={step === id} />
              </button>
              {step === id && <pre>{detail}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Composer(props: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  agentId: string;
  busy: boolean;
  disabled: boolean;
  placeholder: string;
  model: string;
  onModel: (() => void) | undefined;
  onSent: () => void;
}) {
  const {
    inputRef,
    agentId,
    busy,
    disabled,
    placeholder,
    model,
    onModel,
    onSent,
  } = props;
  const [text, setText] = useState('');
  const { problem, act } = useAction();
  const send = () => {
    if (!text.trim() || disabled) return;
    const typed = text;
    setText('');
    onSent();
    act(() =>
      call('send', { agentId, text: typed }).catch((error: unknown) => {
        setText(typed);
        throw error;
      }),
    );
  };
  return (
    <div className="composer-row">
      <form
        className="composer"
        onSubmit={event => {
          event.preventDefault();
          send();
        }}
      >
        {problem && (
          <p className="nw-problem" role="alert">
            {problem}
          </p>
        )}
        <textarea
          ref={inputRef}
          aria-label="Message"
          placeholder={placeholder}
          rows={1}
          value={text}
          disabled={disabled}
          onChange={event => {
            setText(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') event.currentTarget.blur();
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.nativeEvent.isComposing
            )
              return;
            event.preventDefault();
            send();
          }}
        />
        <div className="composer-end">
          <button type="button" disabled={!onModel} onClick={onModel}>
            {model}, on this Mac {onModel && <Chevron open={false} />}
          </button>
          {busy && !text ? (
            <Button onClick={() => void call('stop', { agentId })}>Stop</Button>
          ) : (
            <button
              type="submit"
              className="send"
              aria-label="Send"
              disabled={disabled}
            >
              <ArrowUp />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
