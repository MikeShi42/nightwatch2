import { UnstyledButton } from '@mantine/core';
import { AgentIcon, Button, SidebarIcon } from '@nightwatch/components';
import type { AppState } from '@nightwatch/shared';
import { useCallback, useEffect, useId, useState } from 'react';
import { Archived } from './archived.tsx';
import { Chat, type Arrival, type Tab } from './chat.tsx';
import { CommandPalette, type Destination } from './command-palette.tsx';
import { ChooseModel } from './choose-model.tsx';
import { DownloadBar } from './models.tsx';
import { Connections } from './connections.tsx';
import { Nav, pageNames, type Page } from './nav.tsx';
import { Settings } from './settings.tsx';
import { SettingsTabs } from './settings-tabs.tsx';
import { evalRun } from './eval-run.ts';
import { OpenAgent } from './open-agent.ts';
import { clearedItems, listItems, needCount } from './open-items.ts';
import { pageEntryId } from './results.ts';
import { usePresence } from './presence.ts';
import { useWide } from './wide.ts';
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
  const [page, setPage] = useState<Page>({
    agent: evalRun?.agent ?? 'main',
  });
  const [tab, setTab] = useState<Tab>('chat');
  const [adding, setAdding] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  const agentId = typeof page === 'object' ? page.agent : null;
  const agent = state.agents.find(({ id }) => id === agentId);
  // Main follows the other agents, so it has no schedule of its own.
  const schedule =
    agent && agent.id !== 'main' ? agent.schedule.full : undefined;
  const hasViewTabs =
    agentId && (agentId !== 'main' || state.setup.stage === 'done');
  const settingsAvailable = !['job', 'connect'].includes(state.setup.stage);
  const chat = agent?.id ?? 'main';
  const wide = useWide();
  // It opens by itself when there is room and something to see.
  const [listOpen, setListOpen] = useState<boolean | null>(null);
  const canList =
    agentId !== null && tab === 'chat' && state.setup.stage === 'done';
  const listShown =
    canList &&
    (listOpen ??
      (wide &&
        listItems(state, chat).length + clearedItems(state, chat).length > 0));
  const needs = needCount(state, chat);
  const [searching, setSearching] = useState(false);
  const [arrival, setArrival] = useState<(Arrival & Destination) | null>(null);
  const go = useCallback((to: Page) => {
    setTab('chat');
    setPage(to);
    // A settings page that is already open stays as it is.
    setArrival(was =>
      (to === 'settings' || to === 'connections') && was?.page === to
        ? was
        : null,
    );
  }, []);
  const changeTab = (to: Tab) => {
    setTab(to);
    setArrival(null);
  };
  const arrive = (to: Destination) => {
    setSearching(false);
    setPage(to.page);
    setTab(to.tab ?? 'chat');
    setArrival(was => ({ ...to, visit: (was?.visit ?? 0) + 1 }));
  };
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
      const searches = event.key.toLowerCase() === 'k';
      if (!opensSettings && !togglesSidebar && !searches) return;
      event.preventDefault();
      if (event.repeat) return;
      if (searches) setSearching(open => !open);
      else if (opensSettings) {
        setSearching(false);
        go('settings');
      } else toggleSidebar();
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
          <span className="page-name">
            {agent?.name ??
              (typeof page === 'string' ? pageNames[page] : 'Main')}
          </span>
          <small className="page-schedule" title={schedule}>
            {schedule}
          </small>
          {canList && (
            <Button
              aria-expanded={listShown}
              onClick={() => {
                setListOpen(!listShown);
              }}
            >
              {listShown
                ? 'Hide list'
                : needs
                  ? `${needs} ${needs === 1 ? 'needs' : 'need'} you`
                  : 'Show list'}
            </Button>
          )}
          {hasViewTabs && (
            <SettingsTabs
              id={viewTabs}
              label="Agent view"
              pages={['chat', 'settings']}
              selected={tab === 'chat' ? 'chat' : 'settings'}
              onSelect={view => {
                if (view === 'chat') changeTab('chat');
                else if (tab === 'chat') changeTab('general');
              }}
            />
          )}
        </header>
        {evalRun && (
          <div className="eval-bar" role="note">
            <b>Eval: {evalRun.name}</b> Fake accounts. Closing this window
            deletes this copy.
          </div>
        )}
        <DownloadBar state={state} />
        {page === 'settings' ? (
          <Settings
            key={arrival?.visit}
            state={state}
            start={arrival?.section}
            control={arrival?.control}
          />
        ) : page === 'connections' ? (
          <Connections
            key={arrival?.visit}
            state={state}
            control={arrival?.control}
          />
        ) : page === 'archived' ? (
          <Archived
            state={state}
            onRestored={agentId => go({ agent: agentId })}
          />
        ) : (
          <OpenAgent
            value={(agentId, pageId) => {
              if (pageId === undefined) go({ agent: agentId });
              else
                arrive({
                  page: { agent: agentId },
                  entryId: pageEntryId(pageId),
                });
            }}
          >
            <Chat
              key={agent?.id ?? 'main'}
              agentId={agent?.id ?? 'main'}
              state={state}
              tab={tab}
              viewTabs={hasViewTabs ? viewTabs : undefined}
              onTab={changeTab}
              arrival={arrival}
              onSettings={() => go('settings')}
              list={listShown ? (wide ? 'beside' : 'over') : null}
              onList={setListOpen}
            />
          </OpenAgent>
        )}
      </main>
      {searching && (
        <CommandPalette
          state={state}
          settingsAvailable={settingsAvailable}
          onGo={arrive}
          onClose={() => setSearching(false)}
        />
      )}
    </div>
  );
}
