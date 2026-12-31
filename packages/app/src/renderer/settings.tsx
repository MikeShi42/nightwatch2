import { Menu, Button, Switch, TextField } from '@nightwatch/components';
import {
  searchProviderNames,
  type AppState,
  type CloudSearchProvider,
  type SearchProvider,
} from '@nightwatch/shared';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ModelPicker } from './model-picker.tsx';
import { RecentChanges } from './recent-changes.tsx';
import { SettingsTabs } from './settings-tabs.tsx';
import { Tokens } from './tokens.tsx';
import { call, forgetConversations } from './store.ts';
import { useAction } from './use-action.ts';

const Row = ({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) => (
  <div className="setting">
    <span className="nw-grow">
      {title}
      {note && <small>{note}</small>}
    </span>
    {children}
  </div>
);

function ExaKey({ saved }: { saved: boolean }) {
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const { busy, problem, act } = useAction();
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (editing) field.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      button.current?.focus();
    }
  }, [editing]);

  const close = () => {
    returnFocus.current = true;
    setKey('');
    setEditing(false);
  };
  const save = (next: string | null) => {
    act(async () => {
      await call('setExaKey', { key: next });
      close();
    });
  };

  return (
    <>
      <Row
        title="Exa API key"
        note={saved ? 'API key saved' : 'Use an API key from your Exa account.'}
      >
        {!editing && (
          <Button ref={button} onClick={() => setEditing(true)}>
            {saved ? 'Change Exa API key' : 'Add Exa API key'}
          </Button>
        )}
      </Row>
      {editing && (
        <form
          className="setting"
          onSubmit={event => {
            event.preventDefault();
            if (!busy && key.trim()) save(key.trim());
          }}
          onKeyDown={event => {
            if (event.key === 'Escape' && !busy) {
              event.stopPropagation();
              close();
            }
          }}
        >
          <TextField
            ref={field}
            aria-label="Exa API key"
            type="password"
            autoComplete="off"
            value={key}
            onChange={event => setKey(event.target.value)}
          />
          <Button type="submit" kind="main" disabled={busy || !key.trim()}>
            Save
          </Button>
          <Button disabled={busy} onClick={close}>
            Cancel
          </Button>
          {saved && (
            <Button disabled={busy} onClick={() => save(null)}>
              Remove key
            </Button>
          )}
        </form>
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function WebSearchSettings({
  state,
  change,
}: {
  state: AppState;
  change: (next: Partial<AppState['settings']>) => void;
}) {
  const heading = useId();
  const { cloudSearchProvider, searchProvider } = state.settings;
  const usesOpenAi =
    state.model?.provider === 'chatgpt' && cloudSearchProvider === 'model';
  const providers = Object.entries(searchProviderNames).map(([id, name]) => (
    <option key={id} value={id}>
      {name}
    </option>
  ));
  return (
    <section aria-labelledby={heading}>
      <h2 id={heading}>Web search</h2>
      <Row
        title="Cloud model search"
        note={
          cloudSearchProvider === 'model'
            ? 'Uses the local search provider for cloud models without built-in search.'
            : undefined
        }
      >
        <Menu
          aria-label="Cloud model search"
          value={cloudSearchProvider}
          onChange={event =>
            change({
              cloudSearchProvider: event.target.value as CloudSearchProvider,
            })
          }
        >
          <option value="model">Built-in when available</option>
          {providers}
        </Menu>
      </Row>
      <Row
        title="Local model search"
        note="Search queries go to the selected service."
      >
        <Menu
          aria-label="Local model search"
          value={searchProvider}
          onChange={event =>
            change({ searchProvider: event.target.value as SearchProvider })
          }
        >
          {providers}
        </Menu>
      </Row>
      {usesOpenAi && (
        <Row
          title="OpenAI"
          note="Uses your ChatGPT plan. Manage the connection under Model."
        />
      )}
      {(searchProvider === 'exa' || cloudSearchProvider === 'exa') && (
        <ExaKey saved={state.exaKeySaved} />
      )}
    </section>
  );
}

const pages = ['model', 'usage', 'schedule', 'general'] as const;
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
              <WebSearchSettings state={state} change={change} />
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
          {page === 'general' && (
            <>
              <RecentChanges state={state} />
              <section>
                <h2>Start over</h2>
                <Row
                  title="Reset Nightwatch and run setup again"
                  note="Deletes agents, archived ones too, with their permissions and memory. Keeps connections and downloaded models."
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
