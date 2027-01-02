import { UnstyledButton } from '@mantine/core';
import {
  TextField,
  AgentIcon,
  ArrowUp,
  Button,
  Buttons,
  Card,
  Chevron,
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
import { Center, PlanBar } from './center.tsx';
import {
  clearedItems,
  foundInSetup,
  inSections,
  isOpen,
  listItems,
  startsFresh,
  useNumbers,
  type Grouping,
} from './open-items.ts';
import { ReviewItems } from './review-list.tsx';
import { AgentText } from './agent-text.tsx';
import { DigestCard, inBlocks } from './digest.tsx';
import { OpenAgent } from './open-agent.ts';
import { PAGE_GREW, PageCard } from './page-view.tsx';
import { TurnLinks } from './turn-links.tsx';
import { ActiveList, withResults, type Shown } from './results.ts';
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

const waits = (items: HeldAction[]) =>
  items.some(({ status }) => status === 'pending');

export function Chat({
  agentId,
  state,
  tab,
  onTab,
  onSettings,
  viewTabs,
  arrival,
  list: listShown,
  onList,
}: {
  /** Whether the open items are shown, and over the chat or beside it. */
  list: 'beside' | 'over' | null;
  onList: (show: boolean) => void;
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
  const found = isMain ? foundInSetup(state) : [];
  // The chat has what this agent needs the user for. Main's has only its own.
  const chatItems = state.held.filter(
    held =>
      held.agentId === agentId &&
      held.component !== 'suggestion' &&
      held.later === undefined &&
      (held.needsYou || held.status === 'cleared'),
  );
  const placed = withResults(agentId, entries, settingUp ? [] : chatItems);
  const digests = conversation?.digests ?? [];
  const blocks = inBlocks(placed, digests);
  const times = timesIn(placed, digests);
  const listed = settingUp ? [] : listItems(state, agentId);
  const open = listed.filter(isOpen);
  const [by, setBy] = useState<Grouping>('agent');
  const mixed = isMain && new Set(open.map(held => held.agentId)).size > 1;
  const sections = inSections(open, state, mixed ? by : 'urgency');
  const numbers = useNumbers(
    `${state.list?.id} ${mixed && by}`,
    sections.flatMap(({ items }) => items.map(({ id }) => id)),
  );
  const [picked, setPicked] = useState<string | null>();
  /** The item the message box is about. */
  const [aboutId, setAbout] = useState<string | null>(null);
  const about = open.find(({ id }) => id === aboutId);
  /** What the user said about items one at a time, until it is sent. */
  const [said, setSaid] = useState<Record<string, string>>({});
  const notes = numbers.flatMap((id, at) => {
    const words = open.some(held => held.id === id) ? said[id] : undefined;
    return words ? [`${at + 1}. ${words}`] : [];
  });
  // The newest list is open and has the keys, until the user picks another.
  const [using, setUsing] = useState<{ list: string; history: boolean }>();
  const inChat = placed.flatMap(entry =>
    entry.kind === 'results' ? [entry] : [],
  );
  const lists = [
    ...(waits(found) ? ['found'] : []),
    ...(open.length ? ['list'] : []),
    ...inChat.flatMap(({ id, items }) => (waits(items) ? [id] : [])),
  ];
  const hasList = (list: string) =>
    list === 'handled' ||
    (list === 'list' && listed.length > 0) ||
    (list === 'found' && found.length > 0) ||
    inChat.some(({ id }) => id === list);
  const goToItem = (id: string) => {
    setPicked(id);
    setAbout(id);
    setUsing({ list: 'list', history: false });
    onList(true);
  };
  const inOrder = sections.flatMap(({ items }) => items);
  const move = (step: 1 | -1) => {
    const at = inOrder.findIndex(({ id }) => id === aboutId);
    const next =
      at === -1 ? inOrder.at(step === 1 ? 0 : -1) : inOrder[at + step];
    if (next) goToItem(next.id);
  };
  const deliver = (text: string) =>
    call('send', { agentId, text, items: numbers }).then(() => {
      setSaid({});
    });
  const sendNotes = (lines: string[]) => {
    setAbout(null);
    setPicked(null);
    return deliver(lines.join('\n'));
  };
  /** Takes what was said about one item, and goes on to the next. */
  const sayAbout = (held: HeldAction, text: string) => {
    const words = { ...said, [held.id]: text };
    const at = inOrder.indexOf(held);
    const next = inOrder.slice(at + 1).find(({ id }) => !words[id]);
    setSaid(words);
    if (next) {
      goToItem(next.id);
      return Promise.resolve();
    }
    return sendNotes(
      numbers.flatMap((id, n) => (words[id] ? [`${n + 1}. ${words[id]}`] : [])),
    );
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
    <ActiveList
      value={{
        active,
        use: (list, history) => {
          setUsing({ list, history });
          // Opening one by hand leaves the one the user was talking about.
          setAbout(null);
        },
      }}
    >
      <div className="chat-side">
        <div className="chat-main">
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
              atEnd.current =
                at.scrollHeight - at.scrollTop - at.clientHeight < 40;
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
                          {page === 'skills' && (
                            <AgentSkills agentId={agentId} />
                          )}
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
                <>
                  <ShownTimes value={busy ? { ...times, last: null } : times}>
                    {isMain && !settingUp && <Problems state={state} />}
                    {conversation?.instructions &&
                      (entries.length > 0 || run) && (
                        <details className="agent-message">
                          <summary>Original instructions</summary>
                          <blockquote className="agent-message-body">
                            {conversation.instructions}
                          </blockquote>
                        </details>
                      )}
                    {isMain ? (
                      <MainEntries
                        entries={placed}
                        items={listed}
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
                          state.agents.find(({ id }) => id === agentId)?.icon ??
                          ''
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
                </>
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
                : about
                  ? text => sayAbout(about, text)
                  : text => deliver([...notes, text].join('\n'))
            }
            about={
              about && tab === 'chat'
                ? `${numbers.indexOf(about.id) + 1}. ${about.title}`
                : null
            }
            onMove={tab === 'chat' && open.length ? move : undefined}
            onLeave={() => {
              setAbout(null);
            }}
            bar={
              tab === 'chat' && (
                <PlanBar
                  open={open}
                  notes={notes.length}
                  onSendNotes={() =>
                    void sendNotes(notes).catch(() => undefined)
                  }
                  onReset={() => {
                    setSaid({});
                    setAbout(null);
                  }}
                />
              )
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
                          : open.length > 1
                            ? `Message ${name}, or “1 yes, 2 tomorrow”`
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
        </div>
        {listShown && tab === 'chat' && !settingUp && (
          <div className="center-place" data-over={listShown === 'over'}>
            <Center
              chat={agentId}
              state={state}
              items={listed}
              sections={sections}
              inChat={held =>
                inChat.some(({ items }) =>
                  items.some(({ id }) => id === held.id),
                )
              }
              cleared={clearedItems(state, agentId)}
              numbers={numbers}
              grouping={mixed ? by : null}
              onGrouping={setBy}
              picked={picked}
              setPicked={setPicked}
              about={about?.id ?? null}
              onClose={
                listShown === 'over'
                  ? () => {
                      onList(false);
                    }
                  : undefined
              }
            />
          </div>
        )}
      </div>
    </ActiveList>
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

/** Agents that stopped because nobody read what they made. */
function Paused({ state }: { state: AppState }) {
  const { busy, problem, act } = useAction();
  const paused = (state.back?.paused ?? []).flatMap(id =>
    state.agents.filter(agent => agent.id === id),
  );
  if (!paused.length) return null;
  return (
    <>
      <p>
        I paused {paused.map(({ name }) => name).join(' and ')} on day 7, since
        nobody was reading it.
      </p>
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
      </div>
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

function MainEntries({
  entries,
  items,
  found,
  state,
  arrival,
}: {
  arrival?: Arrival | null | undefined;
  entries: Shown[];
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
      (fresh ? choice === 'wait' : !entries.length) ? (
        <ListHead items={items} state={state} />
      ) : null}
      <Paused state={state} />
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
function backWords(state: AppState): string {
  const { back } = state;
  if (!back) return '';
  const letGo = clearedItems(state);
  const { days, awake } = back;
  return [
    awake === 0
      ? `You were away ${plural(days, 'day')}, and your Mac was asleep.`
      : awake < days
        ? `You were away ${plural(days, 'day')}, and your Mac was awake for ${awake} of them.`
        : `You were away ${plural(days, 'day')}.`,
    letGo.length > 0 && `I cleared ${plural(letGo.length, 'older thing')}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What the night came to. What to do about it is on the list beside it. */
function ListHead({ items, state }: { items: HeldAction[]; state: AppState }) {
  const { back } = state;
  const left = items.filter(isOpen);
  const needed = left.filter(({ needsYou }) => needsYou).length;
  // While a missed night is made up, that is what the page is about.
  if (state.missed) return null;
  return (
    <>
      <div className="list-head">
        <h1>
          {back
            ? stillMattersTitle(left.length)
            : needed || left.length < items.length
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
      {back && state.list?.summary && <p>{state.list.summary}</p>}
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
    case 'cleared':
      return entry.items.map(({ id, title, cleared }) => (
        <p key={id} className="cleared-note">
          Cleared “{title}”. {cleared?.why.replace(/\.$/, '')}.
        </p>
      ));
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
  /** The item it is about. Without one, it is about anything. */
  about: string | null;
  /** Goes through the items, while the box is empty. */
  onMove: ((step: 1 | -1) => void) | undefined;
  onLeave: () => void;
  bar: React.ReactNode;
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
    about,
    onMove,
    onLeave,
  } = props;
  const [text, setText] = useState('');
  const hint = useId();
  const offered = text || disabled || about ? null : suggestion;
  const { problem, act } = useAction();
  const modelChange = useAction();
  const { model } = state;
  const [switching, setSwitching] = useState<string | null>(null);
  const modelLabel = modelInWords(model);
  const { list, look } = useModels(state, model !== null);
  const levels = list?.groups
    .find(group => group.provider === model?.provider)
    ?.models.find(choice => choice.id === model?.id)?.efforts;
  const issue = modelChange.problem ?? problem;
  const send = () => {
    if (!text.trim() || disabled || modelChange.busy) return;
    const typed = text;
    setText('');
    if (!about) onSent();
    act(() =>
      deliver(typed).catch((error: unknown) => {
        setText(typed);
        throw error;
      }),
    );
  };
  return (
    <div className="composer-row">
      {props.bar}
      {about && (
        <div className="composer-about">
          <span className="nw-grow">
            About <strong>{about}</strong>
          </span>
          <Button kind="quiet" onClick={onLeave}>
            Whole list
          </Button>
        </div>
      )}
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
          placeholder={
            about ? 'What should happen with this?' : (offered ?? placeholder)
          }
          rows={1}
          value={text}
          disabled={disabled}
          onChange={event => {
            setText(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              if (about) onLeave();
              else event.currentTarget.blur();
            }
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (!text && onMove && step && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onMove(step as 1 | -1);
              return;
            }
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
