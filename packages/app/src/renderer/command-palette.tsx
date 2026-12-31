import { AgentIcon, TextField } from '@nightwatch/components';
import type {
  AgentIconValue,
  AppState,
  FoundMessage,
} from '@nightwatch/shared';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { agentPages, type Tab } from './chat.tsx';
import type { Page } from './nav.tsx';
import type { SettingsPage } from './settings.tsx';
import { call } from './store.ts';
import { dayAndTime } from './times.ts';
import './command-palette.css';

/** Somewhere in the app the palette can take the user. */
export interface Destination {
  page: Page;
  tab?: Tab;
  /** For app settings. */
  section?: SettingsPage;
  /** The accessible name of a control there. */
  control?: string;
  /** A message in the agent's chat. */
  entryId?: string;
}

interface Choice {
  id: string;
  label: string;
  /** Other words that find it. */
  words?: string;
  /** Where it is, shown at the end of the line. */
  note?: string;
  icon?: AgentIconValue;
  text?: ReactNode;
  to: Destination;
}

const SHORTEST_SEARCH = 2;

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const sections: { section: SettingsPage; words: string }[] = [
  { section: 'model', words: 'chatgpt gemini ollama' },
  { section: 'usage', words: 'tokens history' },
  { section: 'schedule', words: 'idle sleep night' },
  { section: 'skills', words: 'methods folders add new' },
  { section: 'general', words: 'recent changes undo reset setup start over' },
];

/** Named as they are on their pages, which is how they are found there. */
const controls: { on: SettingsPage | 'connections'; control: string }[] = [
  { on: 'model', control: 'Start local model servers automatically' },
  { on: 'connections', control: 'Cloud model search' },
  { on: 'connections', control: 'Local model search' },
  { on: 'schedule', control: 'Start after your Mac is idle for' },
  { on: 'schedule', control: 'Only when plugged in' },
  { on: 'schedule', control: 'Keep your Mac awake while agents work' },
  { on: 'schedule', control: 'Start when you log in' },
];

function agentChoices(state: AppState): Choice[] {
  const main = { id: 'main', name: 'Main', icon: 'star' };
  const listed = state.agents.some(({ id }) => id === 'main');
  return [...(listed ? [] : [main]), ...state.agents]
    .sort((a, b) => Number(b.id === 'main') - Number(a.id === 'main'))
    .map(({ id, name, icon }) => ({
      id: `agent-${id}`,
      label: name,
      icon,
      to: { page: { agent: id } },
    }));
}

function pageChoices(state: AppState): Choice[] {
  return [
    ...sections.map(({ section, words }) => ({
      id: `settings-${section}`,
      label: capital(section),
      words: `settings ${words}`,
      to: { page: 'settings' as const, section },
    })),
    {
      id: 'connections',
      label: 'Connections',
      words: [
        'settings gmail google calendar mcp servers accounts web search duckduckgo parallel exa api key',
        ...[...state.offers, ...state.servers].map(({ name }) => name),
      ].join(' '),
      to: { page: 'connections' },
    },
    ...(state.archived.length
      ? [
          {
            id: 'archived',
            label: 'Archived',
            words: 'agents restore delete',
            to: { page: 'archived' as const },
          },
        ]
      : []),
  ];
}

const controlChoices = (): Choice[] =>
  controls.map(({ on, control }) => ({
    id: `control-${control}`,
    label: control,
    words: 'settings',
    note: capital(on),
    to:
      on === 'connections'
        ? { page: on, control }
        : { page: 'settings', section: on, control },
  }));

const agentSettingChoices = (state: AppState): Choice[] =>
  state.agents
    .filter(({ id }) => id !== 'main' || state.setup.stage === 'done')
    .flatMap(({ id, name, icon }) =>
      agentPages.map(tab => ({
        id: `agent-${id}-${tab}`,
        label: `${name} ${capital(tab)}`,
        words: 'settings',
        icon,
        to: { page: { agent: id }, tab },
      })),
    );

/** Those with every word, the closest names first. */
function matching(choices: Choice[], text: string): Choice[] {
  const wanted = text.toLowerCase();
  const parts = wanted.split(/\s+/).filter(Boolean);
  const rank = ({ label, words = '' }: Choice) => {
    const name = label.toLowerCase();
    if (name.startsWith(wanted)) return 0;
    if (parts.every(part => name.includes(part))) return 1;
    const all = `${name} ${words}`;
    return parts.every(part => all.includes(part)) ? 2 : null;
  };
  return choices
    .flatMap(choice => {
      const at = rank(choice);
      return at === null ? [] : [{ choice, at }];
    })
    .sort((a, b) => a.at - b.at)
    .map(({ choice }) => choice);
}

function messageChoice(found: FoundMessage, state: AppState): Choice[] {
  const agent = state.agents.find(({ id }) => id === found.agentId);
  if (!agent) return [];
  const { before, match, after, at, entryId, from, title } = found;
  const who = from === 'user' ? 'You: ' : '';
  return [
    {
      id: `message-${agent.id}-${entryId}`,
      label: `${agent.name}, ${title ? `${title}, ` : ''}${who}${before}${match}${after}`,
      icon: agent.icon,
      ...(at ? { note: dayAndTime(at) } : {}),
      text: (
        <>
          <span>
            {agent.name}
            {title && `, ${title}`}
          </span>
          <small>
            {who}
            {before}
            <mark>{match}</mark>
            {after}
          </small>
        </>
      ),
      to: { page: { agent: agent.id }, entryId },
    },
  ];
}

/** What was said in every chat, asked for once the user stops typing. */
function useMessages(text: string) {
  const [answer, setAnswer] = useState<{
    text: string;
    found: FoundMessage[];
    problem?: string;
  }>({ text: '', found: [] });
  const asks = text.length >= SHORTEST_SEARCH;
  useEffect(() => {
    if (!asks) return;
    let current = true;
    const timer = setTimeout(() => {
      call('searchConversations', { text }).then(
        found => {
          if (current) setAnswer({ text, found });
        },
        (error: unknown) => {
          if (current)
            setAnswer({
              text,
              found: [],
              problem: error instanceof Error ? error.message : String(error),
            });
        },
      );
    }, 120);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [asks, text]);
  const ready = answer.text === text;
  return {
    found: asks && ready ? answer.found : [],
    problem: asks && ready ? answer.problem : undefined,
    waiting: asks && !ready,
  };
}

export function CommandPalette({
  state,
  settingsAvailable,
  onGo,
  onClose,
}: {
  state: AppState;
  settingsAvailable: boolean;
  onGo: (to: Destination) => void;
  onClose: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const text = typed.trim();
  const { found, problem, waiting } = useMessages(text);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Closing, not just going away, is what gives the focus back.
    return () => element?.close();
  }, []);

  const groups = [
    { title: 'Agents', choices: matching(agentChoices(state), text) },
    {
      title: 'Settings',
      choices: settingsAvailable
        ? matching(
            [...pageChoices(state), ...(text ? controlChoices() : [])],
            text,
          )
        : [],
    },
    {
      title: 'Agent settings',
      choices:
        text && settingsAvailable
          ? matching(agentSettingChoices(state), text)
          : [],
    },
    {
      title: 'Messages and reports',
      choices: found.flatMap(each => messageChoice(each, state)),
    },
  ].filter(({ choices }) => choices.length > 0);
  const choices = groups.flatMap(group => group.choices);
  const at = Math.max(
    0,
    choices.findIndex(choice => choice.id === picked),
  );
  const active = choices[at];
  const optionId = (choice: Choice) => `${id}-${choice.id}`;

  const activeId = active && optionId(active);
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="Search Nightwatch"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        // The dialog itself is only hit outside its content.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette-body">
        <TextField
          autoFocus
          role="combobox"
          aria-label="Search"
          aria-expanded={choices.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          placeholder="Search agents, settings, messages, and reports"
          value={typed}
          onChange={event => {
            setTyped(event.target.value);
            setPicked(null);
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (step) {
              const next =
                choices[(at + step + choices.length) % choices.length];
              if (next) setPicked(next.id);
            } else if (event.key === 'Enter') {
              if (active && !event.repeat) onGo(active.to);
            } else return;
            event.preventDefault();
          }}
        />
        <div
          className="palette-list"
          id={`${id}-list`}
          role="listbox"
          aria-label="Results"
        >
          {groups.map(group => (
            <div key={group.title} role="group" aria-label={group.title}>
              <div className="palette-title" aria-hidden="true">
                {group.title}
              </div>
              {group.choices.map(choice => (
                <div
                  key={choice.id}
                  id={optionId(choice)}
                  className="palette-option"
                  role="option"
                  aria-label={choice.label}
                  aria-selected={choice === active}
                  // Not on enter, which also fires when the list scrolls by.
                  onPointerMove={() => setPicked(choice.id)}
                  // The search field keeps the focus.
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => onGo(choice.to)}
                >
                  {choice.icon !== undefined && (
                    <AgentIcon icon={choice.icon} size={16} />
                  )}
                  <span className="palette-label">
                    {choice.text ?? choice.label}
                  </span>
                  {choice.note && (
                    <span className="palette-note">{choice.note}</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="palette-status" role="status">
          {problem ??
            (choices.length ? '' : waiting ? 'Searching' : 'No matches')}
        </p>
      </div>
    </dialog>
  );
}
