import { UnstyledButton } from '@mantine/core';
import {
  TextField,
  AgentIcon,
  ArrowUp,
  Button,
  Buttons,
  Card,
  Chevron,
  Fact,
  ProgressCard,
  SuggestionCard,
  Well,
} from '@nightwatch/components';
import {
  formatTokens,
  needsYouTitle,
  plural,
  stillMattersTitle,
  type AppState,
  type ChatCauseDetails,
  type ChatEntry,
  type HeldAction,
} from '@nightwatch/shared';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { General, Instructions, Memory } from './agent-pages.tsx';
import { Permissions } from './permissions.tsx';
import { NewAgentCard } from './new-agent-card.tsx';
import { Setup } from './first-run.tsx';
import { inSections, KeyHints, ReviewItems } from './review-list.tsx';
import { AgentText } from './agent-text.tsx';
import { DigestCard, inBlocks } from './digest.tsx';
import { OpenAgent } from './open-agent.ts';
import { PAGE_GREW, PageCard } from './page-view.tsx';
import { TurnLinks } from './turn-links.tsx';
import { ActiveList, repeatsPage, withResults, type Shown } from './results.ts';
import { Receipt } from './receipt.tsx';
import { ChatModelPicker } from './chat-model-picker.tsx';
import { EffortPicker } from './effort-picker.tsx';
import { modelInWords, useModels } from './models.tsx';
import { call, useConversation } from './store.ts';
import { dayAndTime, ShownTimes, timesIn } from './times.ts';
import { useAction } from './use-action.ts';
import { SettingsTabs } from './settings-tabs.tsx';
import { AgentSkills } from './skills.tsx';

const none: ChatEntry[] = [];
export const agentPages = [
  'general',
  'instructions',
  'skills',
  'permissions',
  'memory',
] as const;
/** The chat, or one of the pages of the agent's settings. */
export type Tab = 'chat' | (typeof agentPages)[number];
/** Where the user asked to go from the command palette. */
export interface Arrival {
  /** Tells one visit from the next. */
  visit: number;
  /** A message to show. */
  entryId?: string;
}
type Work = Extract<ChatEntry, { kind: 'work' }>;

/** A list made overnight is for the morning. One made by day is just a list. */
function listName(createdAt: number): string {
  const hour = new Date(createdAt).getHours();
  return hour >= 20 || hour < 12 ? 'This morning’s list' : 'Your list';
}

/** What is on the list, with what the user already answered. */
function listItems(state: AppState): HeldAction[] {
  const since = state.list?.createdAt ?? 0;
  return state.held.filter(
    held =>
      held.component !== 'suggestion' &&
      (held.status === 'pending' ||
        held.status === 'executing' ||
        (held.status !== 'expired' && (held.decidedAt ?? 0) >= since)),
  );
}

export function Chat({
  agentId,
  state,
  tab,
  onTab,
  onSettings,
  viewTabs,
  arrival,
}: {
  agentId: string;
  tab: Tab;
  onTab: (tab: Tab) => void;
  state: AppState;
  onSettings: () => void;
  viewTabs?: string;
  arrival?: Arrival | null;
}) {
  const conversation = useConversation(agentId);
  const settingsTabs = useId();
  const isMain = agentId === 'main';
  const settingUp = state.setup.stage !== 'done';
  const input = useRef<HTMLTextAreaElement>(null);
  const entries = conversation?.entries ?? none;
  const name = state.agents.find(({ id }) => id === agentId)?.name ?? 'Main';
  const run = state.runs.find(current => current.agentId === agentId);
  const early = ['job', 'connect'].includes(state.setup.stage);
  const own = listItems(state).filter(held => held.agentId === agentId);
  const fresh = isMain && startsFresh(state);
  const busy = conversation?.busy ?? false;
  const unread =
    tab === 'chat' &&
    state.agents.some(each => each.id === agentId && each.unread);
  useEffect(() => {
    if (unread) void call('read', { agentId }).catch(() => undefined);
  }, [unread, agentId]);

  // Opening the chat reads it. If it was open all along, it takes a hand on
  // the mouse or a key, since nobody may be there.
  const news = tab === 'chat' && conversation?.digests.at(-1)?.read === false;
  const loaded = conversation !== undefined;
  const newsNow = useRef(news);
  useEffect(() => {
    newsNow.current = news;
  }, [news]);
  useEffect(() => {
    if (loaded && newsNow.current && !document.hidden)
      void call('read', { agentId }).catch(() => undefined);
  }, [loaded, tab, agentId]);
  useEffect(() => {
    if (!news) return;
    const here = () => {
      if (!document.hidden)
        void call('read', { agentId }).catch(() => undefined);
    };
    const signs = ['pointermove', 'pointerdown', 'keydown'];
    for (const sign of signs) window.addEventListener(sign, here);
    return () => {
      for (const sign of signs) window.removeEventListener(sign, here);
    };
  }, [news, agentId]);

  const openAgent = useContext(OpenAgent);
  const all = isMain ? listItems(state) : own;
  // What the first run found is shown where it was told.
  const found =
    fresh && state.setup.firstRun
      ? all.filter(held => held.agentId === state.setup.agentId)
      : [];
  const placed = withResults(
    agentId,
    entries,
    settingUp ? [] : all.filter(held => !found.includes(held)),
    isMain ? state.list?.id : undefined,
  );
  const digests = conversation?.digests ?? [];
  const rest = !isMain && repeatsPage(placed.rest, entries) ? [] : placed.rest;
  // Only once the lists of several updates are one is it clear what is alone.
  const blocks = inBlocks(placed.shown, digests).filter(
    block =>
      isMain ||
      block.kind !== 'entry' ||
      block.entry.kind !== 'results' ||
      !repeatsPage(block.entry.items, entries),
  );
  const drawn = new Set(
    blocks.flatMap(block => (block.kind === 'entry' ? [block.entry.id] : [])),
  );
  // Without the lists that were left out or became part of a later one.
  const shown = placed.shown.filter(
    ({ kind, id }) => kind !== 'results' || drawn.has(id),
  );
  const times = timesIn(shown, digests);
  // The newest list is open and has the keys, until the user picks another.
  const [using, setUsing] = useState<{ list: string; history: boolean }>();
  const waits = (items: HeldAction[]) =>
    items.some(({ status }) => status === 'pending');
  const lists = [
    ...(waits(found) ? ['found'] : []),
    ...(isMain && waits(rest) ? ['list'] : []),
    ...(isMain
      ? shown
      : blocks.flatMap(block => (block.kind === 'entry' ? [block.entry] : []))
    ).flatMap(entry =>
      entry.kind === 'results' && waits(entry.items) ? [entry.id] : [],
    ),
    ...(!isMain && waits(rest) ? ['list'] : []),
  ];
  const hasList = (list: string) => {
    if (list === 'list') return rest.length > 0;
    if (list === 'found') return found.length > 0;
    return shown.some(entry => entry.kind === 'results' && entry.id === list);
  };
  const active =
    using &&
    (lists.includes(using.list) || (using.history && hasList(using.list)))
      ? using.list
      : lists.at(-1);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** Something the user asked for is in view, and stays until they move. */
  const holding = useRef(false);
  const talked = entries.some(({ kind }) => kind === 'user');
  // Main's new list is read from its top. Everything else from its end.
  const fromEnd = !isMain || talked || fresh;
  // Coming back to the chat shows its latest too. Settings start at the top.
  useLayoutEffect(() => {
    atEnd.current = true;
    if (tab !== 'chat') scroller.current?.scrollTo(0, 0);
  }, [tab]);
  useLayoutEffect(() => {
    const at = scroller.current;
    const follow = () => {
      if (tab === 'chat' && atEnd.current && !holding.current && fromEnd && at)
        at.scrollTop = at.scrollHeight;
    };
    follow();
    // A page an agent made gets its height a moment after it appears.
    at?.addEventListener(PAGE_GREW, follow);
    return () => {
      at?.removeEventListener(PAGE_GREW, follow);
    };
  }, [entries, fromEnd, state, tab]);
  // After the two above, so a message that was asked for wins over the end.
  const goTo = arrival?.entryId;
  useLayoutEffect(() => {
    const at = scroller.current;
    if (!arrival?.entryId || !loaded || tab !== 'chat' || !at) return;
    const message = at.querySelector<HTMLElement>(
      `[data-entry="${CSS.escape(arrival.entryId)}"]`,
    );
    if (!message) return;
    if (message instanceof HTMLDetailsElement) message.open = true;
    atEnd.current = false;
    holding.current = true;
    const show = () => {
      message.scrollIntoView({
        block: message.offsetHeight > at.clientHeight ? 'start' : 'center',
      });
    };
    show();
    message.animate(
      [
        { outline: '2px solid #fff', outlineOffset: '6px' },
        { outline: '2px solid transparent', outlineOffset: '6px' },
      ],
      { duration: 1600, easing: 'ease-in' },
    );
    // Reports get their height later and push it away, until the user moves.
    const leave = () => {
      holding.current = false;
      at.removeEventListener(PAGE_GREW, show);
    };
    const signs = ['wheel', 'pointerdown', 'keydown'];
    at.addEventListener(PAGE_GREW, show);
    for (const sign of signs) window.addEventListener(sign, leave);
    return () => {
      leave();
      for (const sign of signs) window.removeEventListener(sign, leave);
    };
  }, [arrival, loaded, tab]);
  useEffect(() => {
    if (!arrival) return;
    if (tab === 'chat') input.current?.focus({ preventScroll: true });
    else document.getElementById(`${settingsTabs}-${tab}-tab`)?.focus();
  }, [arrival, tab, settingsTabs]);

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
        role={viewTabs ? 'tabpanel' : undefined}
        id={
          viewTabs
            ? `${viewTabs}-${tab === 'chat' ? 'chat' : 'settings'}-panel`
            : undefined
        }
        aria-labelledby={
          viewTabs
            ? `${viewTabs}-${tab === 'chat' ? 'chat' : 'settings'}-tab`
            : undefined
        }
        ref={scroller}
        onScroll={({ currentTarget: at }) => {
          atEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40;
        }}
      >
        <div
          className={
            tab === 'chat'
              ? 'column'
              : 'column agent-settings settings-controls'
          }
        >
          {tab !== 'chat' && (
            <>
              <SettingsTabs
                id={settingsTabs}
                label={`Settings for ${name}`}
                pages={agentPages}
                selected={tab}
                onSelect={onTab}
                nested
              />
              {agentPages.map(page => (
                <div
                  key={page}
                  className="agent-settings-panel"
                  id={`${settingsTabs}-${page}-panel`}
                  role="tabpanel"
                  aria-labelledby={`${settingsTabs}-${page}-tab`}
                  hidden={tab !== page}
                >
                  {tab === page && (
                    <>
                      {page === 'general' && (
                        <General
                          agentId={agentId}
                          onArchived={() => onTab('chat')}
                        />
                      )}
                      {page === 'instructions' && (
                        <Instructions agentId={agentId} />
                      )}
                      {page === 'skills' && <AgentSkills agentId={agentId} />}
                      {page === 'permissions' && (
                        <Permissions agentId={agentId} />
                      )}
                      {page === 'memory' && <Memory agentId={agentId} />}
                    </>
                  )}
                </div>
              ))}
            </>
          )}
          {tab === 'chat' && (
            <ActiveList
              value={{
                active,
                use: (list, history) => {
                  setUsing({ list, history });
                },
              }}
            >
              <ShownTimes value={busy ? { ...times, last: null } : times}>
                {isMain && !settingUp && <Problems state={state} />}
                {conversation?.instructions && (entries.length > 0 || run) && (
                  <details className="agent-message">
                    <summary>Original instructions</summary>
                    <blockquote className="agent-message-body">
                      {conversation.instructions}
                    </blockquote>
                  </details>
                )}
                {isMain ? (
                  <MainEntries
                    entries={shown}
                    items={rest}
                    found={found}
                    state={state}
                    arrival={arrival}
                  />
                ) : (
                  blocks.map(block =>
                    block.kind === 'entry' ? (
                      <Entry
                        key={block.entry.id}
                        entry={block.entry}
                        active={busy}
                        state={state}
                        within={agentId}
                      />
                    ) : (
                      <DigestCard
                        key={`${block.digest.id}-${arrival?.visit}`}
                        goTo={goTo}
                        agentId={agentId}
                        digest={block.digest}
                        entries={block.entries}
                        draw={entry => (
                          <Entry
                            key={entry.id}
                            entry={entry}
                            active={false}
                            state={state}
                          />
                        )}
                      />
                    ),
                  )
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
                {/* Down here, where the user is after asking for it. */}
                {isMain &&
                  state.setup.stage === 'done' &&
                  !state.missed &&
                  state.runs.map(each => (
                    <ProgressCard
                      key={each.agentId}
                      icon={
                        state.agents.find(({ id }) => id === each.agentId)
                          ?.icon ?? ''
                      }
                      run={each}
                      onOpen={() => {
                        openAgent(each.agentId);
                      }}
                      onStop={() =>
                        void call('stop', { agentId: each.agentId })
                      }
                    />
                  ))}
                {!isMain && rest.length > 0 && (
                  <ReviewItems
                    sections={inSections(rest, state)}
                    state={state}
                    within={agentId}
                  />
                )}
                {!busy && conversation?.ideas.length ? (
                  <NextSteps agentId={agentId} ideas={conversation.ideas} />
                ) : null}
                {isMain && !settingUp && <Suggestion state={state} />}
                {busy && !run && (
                  <div className="thinking" role="status">
                    Thinking
                  </div>
                )}
              </ShownTimes>
            </ActiveList>
          )}
        </div>
      </div>
      <Composer
        inputRef={input}
        agentId={agentId}
        inSettings={tab !== 'chat'}
        busy={busy}
        disabled={isMain && state.setup.stage === 'connect'}
        send={
          isMain && early
            ? text => call('chooseJob', { text })
            : text => call('send', { agentId, text })
        }
        suggestion={
          tab === 'chat' && !busy && !(isMain && settingUp)
            ? (conversation?.suggestion ?? null)
            : null
        }
        placeholder={
          isMain && settingUp && state.setup.stage !== 'connect'
            ? early
              ? 'Or tell me in your own words'
              : 'Tell me what to change'
            : tab === 'instructions' || tab === 'general'
              ? `Tell ${name} what to change`
              : tab === 'skills'
                ? `Tell ${name} which skills to use`
                : tab === 'permissions'
                  ? `Tell ${name} what it can do`
                  : tab === 'memory'
                    ? `Tell ${name} what to fix, add or forget`
                    : entries.findLast(
                          ({ kind }) => kind === 'page' || kind === 'user',
                        )?.kind === 'page'
                      ? `Tell ${name} what to change about this report`
                      : `Message ${name}`
        }
        onSent={() => {
          // The answer comes at the end, wherever the user was reading.
          atEnd.current = true;
          holding.current = false;
          onTab('chat');
        }}
        state={state}
        onSettings={settingUp ? undefined : onSettings}
      />
    </>
  );
}

/** What the user might ask next. A press sends those very words. */
function NextSteps({ agentId, ideas }: { agentId: string; ideas: string[] }) {
  const { busy, problem, act } = useAction();
  return (
    <>
      <div className="chips" role="group" aria-label="Next steps">
        {ideas.map(text => (
          <UnstyledButton
            type="button"
            key={text}
            className="nw-chip"
            disabled={busy}
            onClick={() => {
              act(() => call('send', { agentId, text }));
            }}
          >
            {text}
          </UnstyledButton>
        ))}
      </div>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** An idea from Main, one at a time. */
function Suggestion({ state }: { state: AppState }) {
  const { busy, problem, act } = useAction();
  const held = state.held.find(
    ({ component, status }) =>
      component === 'suggestion' && status === 'pending',
  );
  if (!held) return null;
  return (
    <SuggestionCard
      held={held}
      icon="star"
      busy={busy}
      problem={problem}
      onAnswer={answer => {
        act(() => call('answer', { heldId: held.id, answer }));
      }}
      onDecline={() => {
        act(() => call('decline', { heldId: held.id }));
      }}
    />
  );
}

/** What left the list without the user, so nothing is ever just gone. */
function LetGo({ state }: { state: AppState }) {
  const { busy, problem, act } = useAction();
  const [open, setOpen] = useState(false);
  const paused = (state.back?.paused ?? []).flatMap(id =>
    state.agents.filter(agent => agent.id === id),
  );
  if (!state.letGo.length && !paused.length) return null;
  return (
    <>
      {paused.length > 0 && (
        <p>
          I paused {paused.map(({ name }) => name).join(' and ')} on day 7,
          since nobody was reading it.
        </p>
      )}
      <div className="chips">
        {paused.map(({ id, name }) => (
          <UnstyledButton
            type="button"
            key={id}
            className="nw-chip"
            disabled={busy}
            onClick={() => {
              act(() => call('updateAgent', { agentId: id, paused: false }));
            }}
          >
            Resume {name}
          </UnstyledButton>
        ))}
        {state.letGo.length > 0 && (
          <UnstyledButton
            type="button"
            className="nw-chip"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            See what I let go
          </UnstyledButton>
        )}
      </div>
      {open && (
        <Well label="Let go">
          {state.letGo.map(({ id, title, reason }) => (
            <Fact key={id} name={title} value={reason} />
          ))}
        </Well>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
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

/** Setup is still what Main's page is about, until there is a first list. */
const startsFresh = (state: AppState) =>
  state.setup.stage !== 'done' ||
  (state.setup.agentId !== null && !state.list && !state.missed);

function MainEntries({
  entries,
  items,
  found,
  state,
  arrival,
}: {
  arrival?: Arrival | null | undefined;
  entries: Shown[];
  /** What isn't further down in the chat already. */
  items: HeldAction[];
  found: HeldAction[];
  state: AppState;
}) {
  const listId = state.list?.id;
  const at = entries.findIndex(
    entry => entry.kind === 'list' && entry.listId === listId,
  );
  const { stage, agentId, choice } = state.setup;
  const fresh = startsFresh(state);
  const before = at === -1 ? entries : entries.slice(0, at);
  const after = at === -1 ? [] : entries.slice(at + 1);
  // The work that made the list reads better under it than above its title.
  const maker = before.at(-1)?.kind === 'work' ? before.at(-1) : undefined;
  const talkedSince = after.some(({ kind }) => kind === 'user');
  const list = (
    <TodaysList items={items} state={state} folded={talkedSince} key={listId} />
  );
  const draw = (entry: Shown) => (
    <Entry key={entry.id} entry={entry} active={false} state={state} />
  );
  // Yesterday's chat stays, out of the way of this morning's list.
  const earlier = maker && at !== -1 ? before.slice(0, -1) : before;
  if (stage !== 'done')
    return (
      <>
        <Setup state={state} items={found} />
        {entries.map(draw)}
      </>
    );
  return (
    <>
      {fresh ? (
        <Setup state={state} items={found} />
      ) : (
        agentId && (
          <Earlier title="How we set this up">
            <Setup state={state} items={[]} />
          </Earlier>
        )
      )}
      {at !== -1 && earlier.length > 0 ? (
        <Earlier
          key={arrival?.visit}
          title={`Earlier, ${plural(earlier.length, 'message')}`}
          startOpen={earlier.some(({ id }) => id === arrival?.entryId)}
        >
          {earlier.map(draw)}
        </Earlier>
      ) : null}
      {state.missed && <Missed state={state} />}
      {at !== -1 ||
      state.list ||
      items.length ||
      (fresh ? choice === 'wait' : !entries.length)
        ? !state.missed || items.length > 0
          ? list
          : null
        : null}
      <LetGo state={state} />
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
  title,
  startOpen = false,
  children,
}: {
  title: string;
  startOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="earlier">
      <UnstyledButton
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {title} <Chevron open={open} />
      </UnstyledButton>
      {open && children}
    </div>
  );
}

/** What the app knows for sure about the time away. */
function backWords({ back, letGo }: AppState): string {
  if (!back) return '';
  const { days, awake } = back;
  return [
    awake === 0
      ? `You were away ${plural(days, 'day')}, and your Mac was asleep.`
      : awake < days
        ? `You were away ${plural(days, 'day')}, and your Mac was awake for ${awake} of them.`
        : `You were away ${plural(days, 'day')}.`,
    letGo.length > 0 && `I let ${plural(letGo.length, 'older thing')} go.`,
  ]
    .filter(Boolean)
    .join(' ');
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
  const openAgent = useContext(OpenAgent);
  const left = items.filter(({ status }) => status === 'pending').length;
  if (folded) {
    const handled = items.filter(({ status }) => status !== 'pending');
    return (
      <div className="folded">
        <UnstyledButton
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
        </UnstyledButton>
        {open && left > 0 && (
          <div role="group" aria-label="Still open">
            {inSections(
              items.filter(({ status }) => status === 'pending'),
              state,
            )
              .flatMap(section => section.items)
              .map(({ id, agentId, title, component, pageId }) => {
                const agent = state.agents.find(each => each.id === agentId);
                return (
                  <UnstyledButton
                    type="button"
                    key={id}
                    className="moved"
                    onClick={() => {
                      // Its own chat may not list a page it already shows.
                      if (component === 'page')
                        void call('answer', {
                          heldId: id,
                          answer: 'Opened',
                        }).catch(() => undefined);
                      openAgent(agentId, pageId);
                    }}
                  >
                    <AgentIcon icon={agent?.icon ?? ''} size={18} />
                    <span className="nw-grow">{title}</span>
                    <span className="nw-muted">Now in {agent?.name}</span>
                  </UnstyledButton>
                );
              })}
          </div>
        )}
        {open && handled.length > 0 && (
          <ReviewItems
            sections={[
              {
                title: null,
                items: inSections(handled, state).flatMap(
                  section => section.items,
                ),
              },
            ]}
            state={state}
          />
        )}
      </div>
    );
  }
  const { back } = state;
  const sections = inSections(items, state);
  const needed = (
    sections.find(({ title }) => title === 'Needs you')?.items ?? []
  ).filter(({ status }) => status === 'pending').length;
  return (
    <>
      {/* While a missed night is made up, that is what the page is about. */}
      {!state.missed && (
        <div className="list-head">
          <h1>
            {back
              ? stillMattersTitle(left)
              : needed || left < items.length
                ? needsYouTitle(needed)
                : state.list || items.length
                  ? 'Nothing needs you'
                  : 'All set for tonight'}
          </h1>
          <p>
            {back
              ? backWords(state)
              : (state.list?.summary ??
                'Your agents run tonight. Leave your Mac plugged in with the lid open. The screen can be off.')}
          </p>
        </div>
      )}
      {items.length > 0 && (
        <ReviewItems
          sections={
            back
              ? [{ title: null, items: sections.flatMap(s => s.items) }]
              : sections
          }
          state={state}
        />
      )}
      {back && state.list?.summary && <p>{state.list.summary}</p>}
      {left > 0 && <KeyHints />}
    </>
  );
}

function Missed({ state }: { state: AppState }) {
  const { busy, problem, act } = useAction();
  const { missed } = state;
  if (!missed) return null;
  const run = state.runs[0];
  const urgent = missed.tasks.find(({ soon }) => soon);
  const answer = (choice: 'run' | 'wait', only?: string) => {
    act(() => call('answerMissedNight', { answer: choice, only }));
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
          <UnstyledButton
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => {
              answer('run');
            }}
          >
            Run it now after all
          </UnstyledButton>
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
            {urgent && missed.tasks.length > 1 && (
              <Button
                disabled={busy}
                onClick={() => {
                  answer('run', urgent.agentId);
                }}
              >
                Just{' '}
                {state.agents.find(({ id }) => id === urgent.agentId)?.name}
              </Button>
            )}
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

interface EntryProps {
  entry: Shown;
  active: boolean;
  state: AppState;
  /** The agent whose chat this is in, if not Main's. */
  within?: string;
}

/** An entry, with the time where that helps. The rest show it on hover. */
function Entry(props: EntryProps) {
  const { above, last } = useContext(ShownTimes);
  const { id } = props.entry;
  return (
    <>
      {above[id] && <div className="cause">{above[id]}</div>}
      <EntryBody {...props} />
      {last?.id === id && <div className="sent">{last.text}</div>}
    </>
  );
}

function EntryBody({ entry, active, state, within }: EntryProps) {
  switch (entry.kind) {
    case 'results':
      return (
        <ReviewItems
          list={entry.id}
          sections={inSections(entry.items, state)}
          state={state}
          {...(within ? { within } : {})}
        />
      );
    case 'user':
      return (
        <div
          className="mine"
          data-entry={entry.id}
          title={entry.at ? dayAndTime(entry.at) : undefined}
        >
          {entry.text}
        </div>
      );
    case 'agent':
      return (
        <AgentText
          text={entry.text}
          title={dayAndTime(entry.at)}
          entryId={entry.id}
        />
      );
    case 'agent-message': {
      const known = [...state.agents, ...state.archived];
      const agent = entry.causeAgent
        ? known.find(({ id }) => id === entry.causeAgent)
        : known.find(({ name }) => name === entry.agentName);
      const outgoing = entry.direction === 'outgoing';
      return (
        <details
          className="agent-message"
          data-entry={entry.id}
          title={entry.at ? dayAndTime(entry.at) : undefined}
        >
          <summary>
            <span className="chat-agent-label">
              {outgoing && 'Sent to '}
              <span className="chat-agent-name">
                <AgentIcon icon={agent?.icon ?? ''} size={16} />
                <span>{entry.agentName}</span>
              </span>
              {!outgoing && ' sent a message'}
            </span>
          </summary>
          <blockquote className="agent-message-body">{entry.text}</blockquote>
        </details>
      );
    }
    case 'work':
      return <WorkLog work={entry} active={active} state={state} />;
    case 'page':
      return (
        <div className="page-entry" data-entry={entry.id}>
          <PageCard pageId={entry.pageId} />
        </div>
      );
    case 'links':
      return <TurnLinks links={entry.links} />;
    case 'receipt':
      return <Receipt ids={entry.changes} />;
    case 'note':
      return <ChatCause text={entry.text} details={entry} state={state} />;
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

function ChatCause({
  text,
  details,
  state,
}: {
  text: string;
  details: ChatCauseDetails;
  state: AppState;
}) {
  const agent = [...state.agents, ...state.archived].find(
    ({ id }) => id === details.causeAgent,
  );
  const prefix =
    agent && text.endsWith(agent.name) ? text.slice(0, -agent.name.length) : '';
  return (
    <div className="cause">
      {agent ? (
        <span className="chat-agent-label">
          {prefix}
          <span className="chat-agent-name">
            <AgentIcon icon={agent.icon} size={16} />
            <span>{text.slice(prefix.length)}</span>
          </span>
        </span>
      ) : (
        text
      )}
      {details.causeDetails && (
        <div className="cause-details">{details.causeDetails}</div>
      )}
    </div>
  );
}

function lasted(work: Work): string {
  const seconds = Math.round(((work.endedAt ?? 0) - work.startedAt) / 1000);
  if (seconds < 60) return plural(Math.max(seconds, 1), 'second');
  return plural(Math.round(seconds / 60), 'minute');
}

/** Everything an agent did, one line at a time, down to the exact call. */
function WorkLog({
  work,
  active,
  state,
}: {
  work: Work;
  active: boolean;
  state: AppState;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const facts = [
    work.endedAt && !active ? `Worked ${lasted(work)}` : 'Working',
    plural(work.steps.length, 'step'),
  ];
  return (
    <div className="work">
      {work.cause && (
        <ChatCause text={work.cause} details={work} state={state} />
      )}
      <UnstyledButton
        type="button"
        className="work-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {facts.join(', ')}
        <Chevron open={open} />
      </UnstyledButton>
      {open && (
        <div className="steps">
          {work.steps.map(({ id, title, note, detail, failed }) => (
            <div key={id}>
              <UnstyledButton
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
              </UnstyledButton>
              {step === id && <pre>{detail}</pre>}
            </div>
          ))}
          {work.tokens > 0 && (
            <p className="nw-muted nw-number">
              {formatTokens(work.tokens)} tokens
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Composer(props: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  agentId: string;
  inSettings: boolean;
  busy: boolean;
  disabled: boolean;
  send: (text: string) => Promise<unknown>;
  placeholder: string;
  /** What the agent thinks the user will say next. Tab fills it in. */
  suggestion: string | null;
  state: AppState;
  /** Missing during setup, when the model can’t be changed here. */
  onSettings: (() => void) | undefined;
  onSent: () => void;
}) {
  const {
    inputRef,
    agentId,
    inSettings,
    busy,
    disabled,
    send: deliver,
    placeholder,
    suggestion,
    state,
    onSettings,
    onSent,
  } = props;
  const [text, setText] = useState('');
  const hint = useId();
  const offered = text || disabled ? null : suggestion;
  const { problem, act } = useAction();
  const modelChange = useAction();
  const { model } = state;
  const [switching, setSwitching] = useState<string | null>(null);
  const modelLabel = modelInWords(model);
  const { list, look } = useModels(state, model?.provider === 'chatgpt');
  const levels = list?.groups
    .find(group => group.provider === model?.provider)
    ?.models.find(choice => choice.id === model?.id)?.efforts;
  const issue = modelChange.problem ?? problem;
  const send = () => {
    if (!text.trim() || disabled || modelChange.busy) return;
    const typed = text;
    setText('');
    onSent();
    act(() =>
      deliver(typed).catch((error: unknown) => {
        setText(typed);
        throw error;
      }),
    );
  };
  return (
    <div className="composer-row">
      <form
        className={inSettings ? 'composer settings-controls' : 'composer'}
        onSubmit={event => {
          event.preventDefault();
          send();
        }}
      >
        {issue && (
          <p className="nw-problem" role="alert">
            {issue}
          </p>
        )}
        <TextField.Area
          ref={inputRef}
          aria-label="Message"
          aria-describedby={offered ? hint : undefined}
          placeholder={offered ?? placeholder}
          rows={1}
          value={text}
          disabled={disabled}
          onChange={event => {
            setText(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') event.currentTarget.blur();
            if (
              event.key === 'Tab' &&
              offered &&
              !event.shiftKey &&
              !event.ctrlKey &&
              !event.altKey &&
              !event.metaKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              setText(offered);
              return;
            }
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
          <div className="composer-models">
            {onSettings ? (
              <ChatModelPicker
                model={model}
                list={list}
                switching={switching}
                disabled={modelChange.busy}
                settings={inSettings}
                onOpen={() => void look()}
                onChange={(ref, label) => {
                  setSwitching(label);
                  modelChange.act(() =>
                    call('chooseModel', ref).finally(() => {
                      setSwitching(null);
                    }),
                  );
                }}
                onSettings={onSettings}
              />
            ) : (
              <Button title={modelLabel} disabled>
                <span className="nw-line">{modelLabel}</span>
              </Button>
            )}
            {model && levels?.length ? (
              <EffortPicker
                key={`${model.provider}/${model.id}`}
                levels={levels}
                effort={model.effort}
                disabled={modelChange.busy}
                inChat
                settings={inSettings}
                onChange={effort => {
                  modelChange.act(() =>
                    call('chooseModel', {
                      provider: model.provider,
                      id: model.id,
                      effort,
                    }),
                  );
                }}
              />
            ) : null}
          </div>
          {offered && (
            <span className="composer-hint nw-muted" id={hint}>
              Tab to fill in
            </span>
          )}
          {busy && !text ? (
            <Button onClick={() => void call('stop', { agentId })}>Stop</Button>
          ) : (
            <Button
              kind="main"
              type="submit"
              className="send"
              aria-label="Send"
              disabled={disabled || modelChange.busy}
            >
              <ArrowUp />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
