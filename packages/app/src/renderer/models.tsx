import { Progress } from '@mantine/core';
import { TextField, Button } from '@nightwatch/components';
import type {
  AppState,
  ModelChoice,
  ModelList,
  ModelRef,
} from '@nightwatch/shared';
import { useCallback, useEffect, useState } from 'react';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

/** What agents read leaves this Mac. */
export const inCloud = ({ provider }: ModelRef) =>
  provider === 'chatgpt' || provider === 'gemini';

/** The model and where it runs, as the message box shows it. */
export const modelInWords = (model: AppState['model']) =>
  !model
    ? 'No model yet'
    : inCloud(model)
      ? model.label
      : model.provider === 'server'
        ? `${model.label}, on your server`
        : `${model.label}, on this Mac`;

/** Models shown from a long list before asking for the rest. */
export const FEW = 3;

export const gigabytes = (bytes: number) => `${Math.round(bytes / 1e9)} GB`;

/** Every model there is. Looks again when a sign-in or download ends. */
export function useModels(state: AppState, enabled = true) {
  const [list, setList] = useState<ModelList | null>(null);
  const look = useCallback(
    () => call('models').then(setList, () => undefined),
    [],
  );
  const { model, download, signingIn } = state;
  useEffect(() => {
    if (enabled) void look();
  }, [enabled, look, model?.id, model?.provider, download?.id, signingIn]);
  return { list, look };
}

export const sizeNote = ({ ready, size, note }: ModelChoice) =>
  ready === 'download' && size ? `Download, ${gigabytes(size)}` : note;

/** Asks for one line of text, such as a key, right where it's needed. */
export function OneLine({
  label,
  placeholder,
  action,
  secret,
  onSend,
  onCancel,
}: {
  label: string;
  placeholder: string;
  action: string;
  secret?: boolean;
  onSend: (text: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  const { busy, problem, act } = useAction();
  return (
    <form
      className="one-line"
      onSubmit={event => {
        event.preventDefault();
        act(() => onSend(text));
      }}
    >
      <TextField
        aria-label={label}
        placeholder={placeholder}
        type={secret ? 'password' : 'text'}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        value={text}
        onChange={event => {
          setText(event.target.value);
        }}
      />
      <Button kind="main" type="submit" disabled={busy || !text.trim()}>
        {action}
      </Button>
      <Button kind="quiet" onClick={onCancel}>
        Cancel
      </Button>
      {problem && (
        <p className="nw-problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

export const GeminiKey = ({
  action = 'Add key',
  onDone,
  onCancel,
}: {
  action?: string;
  onDone: () => Promise<unknown>;
  onCancel: () => void;
}) => (
  <OneLine
    label="Your Gemini API key"
    placeholder="Paste your key"
    action={action}
    secret
    onSend={async key => {
      await call('addGeminiKey', { key });
      await onDone();
    }}
    onCancel={onCancel}
  />
);

/** Over every page, because everything waits for it. */
export function DownloadBar({ state }: { state: AppState }) {
  const { download, model } = state;
  const { busy, problem, act } = useAction();
  if (!download) return null;
  const { id, label, done, total } = download;
  const waiting = model?.provider === 'nightwatch' && model.id === id;
  const percent = Math.floor((done / total) * 100);
  return (
    <section className="download" aria-label="Download">
      <div className="nw-grow">
        <span>
          {download.problem
            ? `${label} stopped at ${percent}%`
            : `Downloading ${label}, ${(done / 1e9).toFixed(1)} of ${gigabytes(total)}`}
        </span>
        <small>
          {problem ??
            download.problem ??
            (waiting
              ? 'You can keep going. Your agents start when it’s here.'
              : `Your agents keep using ${model?.label ?? 'the model they have'} until then.`)}
        </small>
        <Progress
          className="download-bar"
          value={percent}
          aria-label={`Downloading ${label}`}
          styles={{ section: { width: `${percent}%` } }}
        />
      </div>
      {download.problem && (
        <Button
          disabled={busy}
          onClick={() => {
            act(() => call('chooseModel', { provider: 'nightwatch', id }));
          }}
        >
          Try again
        </Button>
      )}
      <Button
        kind="quiet"
        disabled={busy}
        onClick={() => {
          act(() => call('cancelDownload'));
        }}
      >
        Cancel
      </Button>
    </section>
  );
}
