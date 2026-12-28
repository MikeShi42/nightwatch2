import { Button, Moon } from '@nightwatch/components';
import type { LocalModel } from '@nightwatch/shared';
import { useCallback, useEffect, useState } from 'react';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

export const gigabytes = (bytes: number) => `${Math.round(bytes / 1e9)} GB`;

/** The first question, before there is anyone to chat with. */
export function ChooseModel() {
  const [models, setModels] = useState<LocalModel[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const { busy, problem, act } = useAction();
  const look = useCallback(() => {
    void call('models').then(setModels, () => {
      setModels([]);
    });
  }, []);
  useEffect(look, [look]);
  const model = models?.find(({ id }) => id === picked) ?? models?.[0];
  return (
    <div className="app-empty">
      <div className="titlebar" />
      <main className="choose">
        <div>
          <Moon size={26} />
          <h1>Where should your agents think?</h1>
          <p>Nightwatch works while you’re away. You can change this later.</p>
        </div>
        {models?.length === 0 && (
          <div className="choice">
            <strong>No local model found</strong>
            <span>
              Open Ollama and add a model that can use tools, then look again.
            </span>
          </div>
        )}
        {model && (
          <div className="choice">
            <div className="choice-head">
              <strong>Use a model you already have</strong>
              <span>{models?.length} found</span>
            </div>
            <span>Private and free. Nothing to download.</span>
            <div role="radiogroup" aria-label="Model">
              <p>Found on this Mac:</p>
              {models?.map(({ id, label, size }) => (
                <button
                  type="button"
                  key={id}
                  role="radio"
                  aria-checked={id === model.id}
                  onClick={() => {
                    setPicked(id);
                  }}
                >
                  <span className="ring" />
                  <span className="nw-grow">
                    <span>{label}</span>
                    <small>In Ollama</small>
                  </span>
                  <span className="size">{gigabytes(size)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="choose-end">
          {model ? (
            <Button
              kind="main"
              disabled={busy}
              onClick={() => {
                act(() => call('chooseModel', { id: model.id }));
              }}
            >
              {busy ? `Loading ${model.label}` : `Use ${model.label}`}
            </Button>
          ) : (
            models && <Button onClick={look}>Look again</Button>
          )}
          {problem && (
            <p className="nw-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
