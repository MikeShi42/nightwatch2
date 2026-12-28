import {
  AgentIcon,
  Button,
  LinkIcon,
  Moon,
  SidebarIcon,
  SlidersIcon,
} from '@nightwatch/components';
import { formatTokens, type AppState } from '@nightwatch/shared';
import { useState } from 'react';
import { Chat } from './chat.tsx';
import { ChooseModel } from './choose-model.tsx';
import { Connections, Settings } from './settings.tsx';
import { connect, useView } from './store.ts';

/** An agent's id, or one of the two pages that aren't agents. */
type Page = { agent: string } | 'connections' | 'settings';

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
    <ChooseModel />
  ) : (
    <Main state={state} />
  );
}

function Main({ state }: { state: AppState }) {
  const [page, setPage] = useState<Page>({ agent: 'main' });
  const [sidebar, setSidebar] = useState(true);
  const settingUp = state.setup.stage !== 'done';
  const agentId = typeof page === 'object' ? page.agent : null;
  const agent = state.agents.find(({ id }) => id === agentId);
  const others = state.agents.filter(({ id }) => id !== 'main');
  const link = (to: Page) => ({
    'aria-current':
      JSON.stringify(to) === JSON.stringify(page)
        ? ('page' as const)
        : undefined,
    onClick: () => {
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
            <div className="wordmark">
              Nightwatch <Moon size={16} />
            </div>
            <button
              type="button"
              className="main-link"
              {...link({ agent: 'main' })}
            >
              <AgentIcon icon="star" size={24} />
              Main
            </button>
            <div className="agents">
              <div className="agents-title">Agents</div>
              {others.length === 0 && <p>Your agents will show up here.</p>}
              {others.map(({ id, name, icon, running }) => (
                <button type="button" key={id} {...link({ agent: id })}>
                  <AgentIcon icon={icon} />
                  <span>{name}</span>
                  {running && <span className="running" aria-label="Working" />}
                </button>
              ))}
            </div>
            <div className="sidebar-end">
              <button
                type="button"
                disabled={settingUp}
                {...link('connections')}
              >
                <LinkIcon />
                Connections
              </button>
              <button type="button" disabled={settingUp} {...link('settings')}>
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
                      ? 'run on this Mac last night'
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
          {agent?.name ?? (page === 'settings' ? 'Settings' : 'Connections')}
        </header>
        {page === 'settings' ? (
          <Settings state={state} />
        ) : page === 'connections' ? (
          <Connections state={state} />
        ) : (
          <Chat
            key={agent?.id ?? 'main'}
            agentId={agent?.id ?? 'main'}
            state={state}
            onSettings={() => {
              setPage('settings');
            }}
          />
        )}
      </main>
    </div>
  );
}
