import { UnstyledButton } from '@mantine/core';
import { AgentIcon, Button, SidebarIcon } from '@nightwatch/components';
import type { AppState } from '@nightwatch/shared';
import { useState } from 'react';
import { Archived } from './archived.tsx';
import { Chat, type Tab } from './chat.tsx';
import { ChooseModel } from './choose-model.tsx';
import { DownloadBar } from './models.tsx';
import { Connections } from './connections.tsx';
import { Nav, pageNames, type Page } from './nav.tsx';
import { Settings } from './settings.tsx';
import { OpenAgent } from './open-agent.ts';
import { usePresence } from './presence.ts';
import { connect, useView } from './store.ts';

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
  const agentId = typeof page === 'object' ? page.agent : null;
  const agent = state.agents.find(({ id }) => id === agentId);
  const go = (to: Page) => {
    setTab('chat');
    setPage(to);
  };
  const toggle = (
    <UnstyledButton
      type="button"
      className="icon-button"
      aria-label={sidebar ? 'Hide sidebar' : 'Show sidebar'}
      onClick={() => {
        setSidebar(!sidebar);
      }}
    >
      <SidebarIcon />
    </UnstyledButton>
  );
  return (
    <div className="app">
      {sidebar && (
        <Nav
          state={state}
          page={page}
          onPage={go}
          toggle={toggle}
          adding={adding}
          setAdding={setAdding}
        />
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
              <UnstyledButton
                type="button"
                role="tab"
                aria-selected={tab === 'chat'}
                onClick={() => {
                  setTab('chat');
                }}
              >
                Chat
              </UnstyledButton>
              <UnstyledButton
                type="button"
                role="tab"
                aria-selected={tab !== 'chat'}
                onClick={() => {
                  if (tab === 'chat') setTab('general');
                }}
              >
                Settings
              </UnstyledButton>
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
