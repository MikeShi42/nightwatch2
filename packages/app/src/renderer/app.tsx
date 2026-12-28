import {
  AgentIcon,
  Button,
  LinkIcon,
  Moon,
  WorkingIcon,
  Plus,
  SidebarIcon,
  SlidersIcon,
} from '@nightwatch/components';
import { formatTokens, type AppState } from '@nightwatch/shared';
import { useState } from 'react';
import { NewAgent } from './agent-pages.tsx';
import { Archived } from './archived.tsx';
import { Chat, type Tab } from './chat.tsx';
import { ChooseModel } from './choose-model.tsx';
import { DownloadBar, inCloud } from './models.tsx';
import { Connections } from './connections.tsx';
import { Settings } from './settings.tsx';
import { OpenAgent } from './open-agent.ts';
import { usePresence } from './presence.ts';
import { connect, useView } from './store.ts';

/** An agent's id, or one of the pages that aren't agents. */
type Page = { agent: string } | keyof typeof pageNames;
const pageNames = {
  archived: 'Archived',
  connections: 'Connections',
  settings: 'Settings',
};

export function App() {
  const { state, lost } = useView();
  if (!state)
    return (
      <div className="app-empty">
        <div className="titlebar" />
        {lost && (
          <main>
            <h1>Nightwatch didn’t start</h1>
            <p>{lost}</p>
            <Button kind="main" onClick={() => void connect()}>
              Try again
            </Button>
          </main>
        )}
      </div>
    );
  return state.setup.stage === 'model' ? (
    <ChooseModel state={state} />
  ) : (
    <Main state={state} />
  );
}

function Main({ state }: { state: AppState }) {
  usePresence();
  const [page, setPage] = useState<Page>({ agent: 'main' });
  const [tab, setTab] = useState<Tab>('chat');
  const [adding, setAdding] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  // Nothing to see there until there's an agent.
  const early = ['job', 'connect'].includes(state.setup.stage);
  const agentId = typeof page === 'object' ? page.agent : null;
  const agent = state.agents.find(({ id }) => id === agentId);
  const others = state.agents.filter(({ id }) => id !== 'main');
  const link = (to: Page) => ({
    'aria-current':
      JSON.stringify(to) === JSON.stringify(page)
        ? ('page' as const)
        : undefined,
    onClick: () => {
      setTab('chat');
      setPage(to);
    },
  });
  const toggle = (
    <button
      type="button"
      className="icon-button"
      aria-label={sidebar ? 'Hide sidebar' : 'Show sidebar'}
      onClick={() => {
        setSidebar(!sidebar);
      }}
    >
      <SidebarIcon />
    </button>
  );
  return (
    <div className="app">
      {sidebar && (
        <nav aria-label="Agents" className="sidebar">
          <div className="titlebar">{toggle}</div>
          <div className="sidebar-body">
            <button
              type="button"
              className="wordmark"
              title="Go to Main"
              onClick={link({ agent: 'main' }).onClick}
            >
              Nightwatch
            </button>
            <button
              type="button"
              className="main-link"
              {...link({ agent: 'main' })}
            >
              <AgentIcon icon="star" size={24} />
              Main
            </button>
            <div className="agents">
              <div className="agents-title">
                Agents
                {state.setup.stage === 'done' && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Create a new agent"
                    title="Create a new agent"
                    aria-expanded={adding}
                    onClick={() => {
                      setAdding(!adding);
                    }}
                  >
                    <Plus />
                  </button>
                )}
              </div>
              {adding && (
                <NewAgent
                  onCancel={() => {
                    setAdding(false);
                  }}
                  onMade={agentId => {
                    setAdding(false);
                    setTab('chat');
                    setPage({ agent: agentId });
                  }}
                />
              )}
              {others.length === 0 && <p>Your agents will show up here.</p>}
              {others.map(({ id, name, icon, running, unread }) => (
                <button type="button" key={id} {...link({ agent: id })}>
                  <AgentIcon icon={icon} />
                  <span>{name}</span>
                  {running && <WorkingIcon />}
                  {unread && (
                    <span
                      role="img"
                      className="unread"
                      aria-label="Something to read"
                    />
                  )}
                </button>
              ))}
              {state.archived.length > 0 && (
                <button
                  type="button"
                  className="archived-link"
                  {...link('archived')}
                >
                  {state.archived.length} archived
                </button>
              )}
            </div>
            <div className="sidebar-end">
              <button type="button" disabled={early} {...link('connections')}>
                <LinkIcon />
                Connections
              </button>
              <button type="button" disabled={early} {...link('settings')}>
                <SlidersIcon />
                Settings
              </button>
              {state.lastNight && (
                <div className="last-night">
                  <Moon />
                  <span>
                    <strong>
                      {state.lastNight.ran
                        ? `${formatTokens(state.lastNight.tokens)} tokens`
                        : 'Nothing ran'}
                    </strong>
                    <br />
                    {state.lastNight.ran
                      ? state.model && inCloud(state.model)
                        ? 'used last night'
                        : 'run on this Mac last night'
                      : 'on this Mac last night'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </nav>
      )}
      <main className="page">
        <header className="page-head" data-alone={!sidebar}>
          {!sidebar && toggle}
          {agent && <AgentIcon icon={agent.icon} />}
          <span className="nw-grow">
            {agent?.name ??
              (typeof page === 'string' ? pageNames[page] : 'Main')}
          </span>
          {agentId && (agentId !== 'main' || state.setup.stage === 'done') && (
            <div className="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'chat'}
                onClick={() => {
                  setTab('chat');
                }}
              >
                Chat
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab !== 'chat'}
                onClick={() => {
                  if (tab === 'chat') setTab('general');
                }}
              >
                Settings
              </button>
            </div>
          )}
        </header>
        <DownloadBar state={state} />
        {page === 'settings' ? (
          <Settings state={state} />
        ) : page === 'connections' ? (
          <Connections state={state} />
        ) : page === 'archived' ? (
          <Archived
            state={state}
            onRestored={agentId => {
              setTab('chat');
              setPage({ agent: agentId });
            }}
          />
        ) : (
          <OpenAgent
            value={agentId => {
              setTab('chat');
              setPage({ agent: agentId });
            }}
          >
            <Chat
              key={agent?.id ?? 'main'}
              agentId={agent?.id ?? 'main'}
              state={state}
              tab={tab}
              onTab={setTab}
              onSettings={() => {
                setPage('settings');
              }}
            />
          </OpenAgent>
        )}
      </main>
    </div>
  );
}
