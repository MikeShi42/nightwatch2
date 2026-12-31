import { Menu, Button, Switch } from '@nightwatch/components';
import type { AppState } from '@nightwatch/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { ModelPicker } from './model-picker.tsx';
import { RecentChanges } from './recent-changes.tsx';
import { Row } from './setting-row.tsx';
import { SettingsTabs } from './settings-tabs.tsx';
import { Skills } from './skills.tsx';
import { Tokens } from './tokens.tsx';
import { call, forgetConversations } from './store.ts';
import { useAction } from './use-action.ts';

const pages = ['model', 'usage', 'schedule', 'skills', 'general'] as const;
export type SettingsPage = (typeof pages)[number];

export function Settings({
  state,
  start = 'model',
  control,
}: {
  state: AppState;
  /** The page to open on. */
  start?: SettingsPage | undefined;
  /** The name of a control on it to go to. */
  control?: string | undefined;
}) {
  const { settings } = state;
  const [page, setPage] = useState<SettingsPage>(start);
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [resetting, setResetting] = useState(false);
  const { busy, problem, act } = useAction();
  useEffect(() => {
    const named = control
      ? panel.current?.querySelector<HTMLElement>(
          `[aria-label="${CSS.escape(control)}"]`,
        )
      : null;
    (named ?? heading.current)?.focus();
  }, [control]);
  const change = (next: Partial<AppState['settings']>) => {
    act(() => call('updateSettings', next));
  };
  const flip = (
    name: string,
    key:
      | 'onlyWhenPluggedIn'
      | 'keepAwake'
      | 'startAtLogin'
      | 'autoStartModelServer',
  ) => (
    <Switch
      aria-label={name}
      checked={settings[key]}
      aria-disabled={busy}
      onClick={() => {
        if (!busy) change({ [key]: !settings[key] });
      }}
    />
  );
  return (
    <div className="scroll">
      <div className="column settings settings-controls app-settings">
        <h1 ref={heading} tabIndex={-1}>
          Settings
        </h1>
        <SettingsTabs
          id={id}
          label="App settings"
          pages={pages}
          selected={page}
          onSelect={next => {
            if (next !== page) setResetting(false);
            setPage(next);
          }}
        />
        {problem && (
          <p className="nw-problem" role="alert">
            {problem}
          </p>
        )}
        <div
          ref={panel}
          className="app-settings-panel"
          role="tabpanel"
          id={`${id}-${page}-panel`}
          aria-labelledby={`${id}-${page}-tab`}
        >
          {page === 'model' && (
            <>
              <ModelPicker state={state} />
              <Row
                title="Start local model servers automatically"
                note="Starts the selected model’s server when Nightwatch needs it."
              >
                {flip(
                  'Start local model servers automatically',
                  'autoStartModelServer',
                )}
              </Row>
            </>
          )}
          {page === 'usage' && <Tokens />}
          {page === 'schedule' && (
            <section>
              <h2>Scheduled work</h2>
              <p>
                Anything you ask for in chat starts right away, even while
                you’re using your Mac.
              </p>
              <Row title="Start after your Mac is idle for">
                <Menu
                  aria-label="Start after your Mac is idle for"
                  value={settings.idleMinutes}
                  onChange={event => {
                    change({ idleMinutes: Number(event.target.value) });
                  }}
                >
                  {[...new Set([1, 5, 10, 20, 30, 60, settings.idleMinutes])]
                    .sort((a, b) => a - b)
                    .map(minutes => (
                      <option key={minutes} value={minutes}>
                        {minutes === 1 ? '1 minute' : `${minutes} minutes`}
                      </option>
                    ))}
                </Menu>
              </Row>
              <Row title="Only when plugged in">
                {flip('Only when plugged in', 'onlyWhenPluggedIn')}
              </Row>
              <Row
                title="Keep your Mac awake while agents work"
                note="Closing the lid still puts it to sleep, and agents stop."
              >
                {flip('Keep your Mac awake while agents work', 'keepAwake')}
              </Row>
              <Row
                title="Start when you log in"
                note="Runs in the background, so agents work with this window closed."
              >
                {flip('Start when you log in', 'startAtLogin')}
              </Row>
            </section>
          )}
          {page === 'skills' && <Skills />}
          {page === 'general' && (
            <>
              <RecentChanges state={state} />
              <section>
                <h2>Start over</h2>
                <Row
                  title="Reset Nightwatch and run setup again"
                  note="Deletes agents, archived ones too, with their permissions and memory. Keeps connections, skills and downloaded models."
                >
                  {resetting ? (
                    <>
                      <Button
                        kind="main"
                        disabled={busy}
                        onClick={() => {
                          act(async () => {
                            await call('resetSetup');
                            forgetConversations();
                          });
                        }}
                      >
                        Clear it all
                      </Button>
                      <Button
                        kind="quiet"
                        onClick={() => {
                          setResetting(false);
                        }}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      onClick={() => {
                        setResetting(true);
                      }}
                    >
                      Reset setup
                    </Button>
                  )}
                </Row>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
