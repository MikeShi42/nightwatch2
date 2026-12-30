import { UnstyledButton } from '@mantine/core';
import { AgentIcon, Button, SidebarIcon } from '@nightwatch/components';
import type { AppState } from '@nightwatch/shared';
import { useCallback, useEffect, useId, useState } from 'react';
import { Archived } from './archived.tsx';
import { Chat, type Tab } from './chat.tsx';
import { ChooseModel } from './choose-model.tsx';
import { DownloadBar } from './models.tsx';
import { Connections } from './connections.tsx';
import { Nav, pageNames, type Page } from './nav.tsx';
import { Settings } from './settings.tsx';
import { SettingsTabs } from './settings-tabs.tsx';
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
  const viewTabs = useId();
  const [page, setPage] = useState<Page>({ agent: 'main' });
  const [tab, setTab] = useState<Tab>('chat');
  const [adding, setAdding] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  const agentId = typeof page === 'object' ? page.agent : null;
  const agent = state.agents.find(({ id }) => id === agentId);
  const hasViewTabs =
    agentId && (agentId !== 'main' || state.setup.stage === 'done');
  const settingsAvailable = !['job', 'connect'].includes(state.setup.stage);
  const go = useCallback((to: Page) => {
    setTab('chat');
    setPage(to);
  }, []);
  const toggleSidebar = useCallback(() => {
    setSidebar(visible => !visible);
  }, []);
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const opensSettings = event.key === ',' && settingsAvailable;
      const togglesSidebar = event.key.toLowerCase() === 'b';
      if (!opensSettings && !togglesSidebar) return;
      event.preventDefault();
      if (event.repeat) return;
      if (opensSettings) go('settings');
      else toggleSidebar();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  }, [go, settingsAvailable, toggleSidebar]);
  const toggle = (
    <UnstyledButton
      type="button"
      className="icon-button"
      aria-label={sidebar ? 'Hide sidebar' : 'Show sidebar'}
      aria-keyshortcuts="Meta+B"
      onClick={toggleSidebar}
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
          settingsAvailable={settingsAvailable}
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
          {hasViewTabs && (
            <SettingsTabs
              id={viewTabs}
              label="Agent view"
              pages={['chat', 'settings']}
              selected={tab === 'chat' ? 'chat' : 'settings'}
              onSelect={view => {
                if (view === 'chat') setTab('chat');
                else if (tab === 'chat') setTab('general');
              }}
            />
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
              viewTabs={hasViewTabs ? viewTabs : undefined}
              onTab={setTab}
              onSettings={() => go('settings')}
            />
          </OpenAgent>
        )}
      </main>
    </div>
  );
}
