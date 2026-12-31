import { Button, Menu, TextField } from '@nightwatch/components';
import {
  searchProviderNames,
  type AppState,
  type CloudSearchProvider,
  type SearchProvider,
} from '@nightwatch/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Row } from './setting-row.tsx';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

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

export function WebSearchSettings({ state }: { state: AppState }) {
  const heading = useId();
  const { problem, act } = useAction();
  const change = (next: Partial<AppState['settings']>) => {
    act(() => call('updateSettings', next));
  };
  const { cloudSearchProvider, searchProvider } = state.settings;
  const usesOpenAi =
    state.model?.provider === 'chatgpt' && cloudSearchProvider === 'model';
  const providers = Object.entries(searchProviderNames).map(([id, name]) => (
    <option key={id} value={id}>
      {name}
    </option>
  ));
  return (
    <section className="rows" aria-labelledby={heading}>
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
          note="Uses your ChatGPT plan. Manage the connection in Settings → Model."
        />
      )}
      {(searchProvider === 'exa' || cloudSearchProvider === 'exa') && (
        <ExaKey saved={state.exaKeySaved} />
      )}
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
