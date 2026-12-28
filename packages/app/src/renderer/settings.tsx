import { Button, ConnectCard } from '@nightwatch/components';
import type { AppState, LocalModel } from '@nightwatch/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { gigabytes } from './choose-model.tsx';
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

export function Settings({ state }: { state: AppState }) {
  const { settings } = state;
  const [models, setModels] = useState<LocalModel[]>([]);
  const [resetting, setResetting] = useState(false);
  const { busy, problem, act } = useAction();
  useEffect(() => {
    void call('models').then(setModels, () => undefined);
  }, []);
  const change = (next: Partial<AppState['settings']>) => {
    act(() => call('updateSchedulingSettings', next));
  };
  const flip = (
    name: string,
    key: 'onlyWhenPluggedIn' | 'keepAwake' | 'startAtLogin',
  ) => (
    <button
      type="button"
      role="switch"
      aria-label={name}
      aria-checked={settings[key]}
      className="switch"
      onClick={() => {
        change({ [key]: !settings[key] });
      }}
    >
      {settings[key] ? 'On' : 'Off'}
    </button>
  );
  return (
    <div className="scroll">
      <div className="column settings">
        <h1>Settings</h1>
        {problem && (
          <p className="nw-problem" role="alert">
            {problem}
          </p>
        )}
        <section>
          <h2>Model</h2>
          <p>Every agent uses the same one. It runs on this Mac, in Ollama.</p>
          {models.map(({ id, label, size }) => (
            <Row key={id} title={label} note={gigabytes(size)}>
              {id === state.model?.id ? (
                <span className="nw-good">In use</span>
              ) : (
                <Button
                  kind="quiet"
                  disabled={busy}
                  onClick={() => {
                    act(() => call('chooseModel', { id }));
                  }}
                >
                  Use
                </Button>
              )}
            </Row>
          ))}
        </section>
        <section>
          <h2>Scheduled work</h2>
          <p>
            Anything you ask for in chat starts right away, even while you’re
            using your Mac.
          </p>
          <Row title="Start after your Mac is idle for">
            <select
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
            </select>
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
        <section>
          <h2>Start over</h2>
          <Row
            title="Reset Nightwatch and run setup again"
            note="Clears agents, permissions and memory. Keeps connections and downloaded models."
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
      </div>
    </div>
  );
}

export function Connections({ state }: { state: AppState }) {
  const { problem, act } = useAction();
  return (
    <div className="scroll">
      <div className="column settings">
        <h1>Connections</h1>
        {state.gmail ? (
          <section>
            <h2>Connected</h2>
            <Row title="Gmail" note={state.gmail.address} />
          </section>
        ) : (
          <ConnectCard
            address={null}
            connecting={state.gmailConnecting}
            problem={
              problem ??
              state.problems.find(({ id }) => id === 'gmail')?.detail ??
              null
            }
            onConnect={address => {
              act(() => call('connectGmail', { address }));
            }}
          />
        )}
      </div>
    </div>
  );
}
