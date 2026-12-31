import { TextField, Button } from '@nightwatch/components';
import type { AppState, ModelGroup, ModelRef } from '@nightwatch/shared';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { EffortPicker } from './effort-picker.tsx';
import {
  FEW,
  GeminiKey,
  modelInWords,
  OneLine,
  sizeNote,
  useModels,
} from './models.tsx';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

export function ModelPicker({ state }: { state: AppState }) {
  const pickerId = useId();
  const { list, look } = useModels(state);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState('');
  const [adding, setAdding] = useState<'model' | 'server' | 'key' | null>(null);
  const [loading, setLoading] = useState('');
  const { busy, problem, act } = useAction();
  const { model: current, download } = state;
  const chatGptGroup = useRef<HTMLButtonElement>(null);
  const chatGptSignIn = useRef<HTMLButtonElement>(null);
  const chatGptAction = useRef<'sign-in' | 'sign-out' | null>(null);
  const geminiKey = useRef<HTMLButtonElement>(null);
  const geminiKeyClosed = useRef(false);
  const chatGptSignedIn = list?.groups.find(
    ({ provider }) => provider === 'chatgpt',
  )?.signedIn;
  const issue =
    problem ?? state.problems.find(({ id }) => id === 'chatgpt')?.detail;
  useEffect(() => {
    if (chatGptAction.current === 'sign-in' && chatGptSignedIn) {
      chatGptAction.current = null;
      chatGptGroup.current?.focus();
    } else if (
      chatGptAction.current === 'sign-out' &&
      chatGptSignedIn === false
    ) {
      chatGptAction.current = null;
      chatGptSignIn.current?.focus();
    }
  }, [chatGptSignedIn]);
  useEffect(() => {
    if (adding === 'key' || !geminiKeyClosed.current) return;
    geminiKeyClosed.current = false;
    geminiKey.current?.focus();
  }, [adding]);
  const find = query.trim().toLowerCase();
  const isCurrent = (group: ModelGroup, id: string) =>
    current?.provider === group.provider && current.id === id;
  const isOpen = (name: string) =>
    Boolean(find) || (open[name] ?? name === current?.provider);
  const flip = (name: string) => {
    if (!find) setOpen({ ...open, [name]: !isOpen(name) });
  };
  const pick = (ref: ModelRef, selecting = '') => {
    if (busy) return;
    if (current && current.provider !== ref.provider) {
      // Keep the previous provider open if it was open by default.
      setOpen(groups => ({ [current.provider]: true, ...groups }));
    }
    setLoading(selecting);
    act(() =>
      call('chooseModel', ref).finally(() => {
        setLoading('');
      }),
    );
  };

  const groups = (list?.groups ?? [])
    .map(group => ({
      ...group,
      found: find
        ? group.models.filter(({ label, note }) =>
            `${group.name} ${label} ${note}`.toLowerCase().includes(find),
          )
        : group.models,
    }))
    .filter(
      ({ found, canStart, name }) =>
        !find ||
        found.length ||
        (canStart && name.toLowerCase().includes(find)),
    );

  const row = (group: ModelGroup, model: ModelGroup['models'][number]) => {
    const key = `${group.provider}/${model.id}`;
    const name = `${pickerId}-${group.provider}`;
    const description = `${name}-${encodeURIComponent(model.id)}`;
    const coming = group.provider === 'nightwatch' && download?.id === model.id;
    const starting = loading === key && !group.cloud;
    // Downloads leave the current model in use until they're ready.
    const checked = loading ? loading === key : isCurrent(group, model.id);
    const select = () => {
      pick(
        {
          provider: group.provider,
          id: model.id,
          effort: isCurrent(group, model.id) ? current?.effort : undefined,
        },
        model.ready === 'yes' ? key : undefined,
      );
    };
    return (
      <div className="picker-row picker-model" key={key}>
        <label className="picker-choice nw-grow">
          <input
            type="radio"
            name={name}
            className="picker-radio"
            aria-describedby={description}
            checked={checked}
            disabled={model.ready === 'too big'}
            onChange={select}
            onClick={() => {
              if (checked) select();
            }}
          />
          <span>{model.label}</span>
        </label>
        {starting ? (
          <span className="picker-note picker-loading" id={description}>
            <span>{sizeNote(model)}</span>
            <span className="late">Loading</span>
          </span>
        ) : (
          <span className="picker-note" id={description}>
            {coming ? 'Downloading' : sizeNote(model)}
          </span>
        )}
      </div>
    );
  };
  const quiet = (label: string, go: () => void) => (
    <div className="picker-row picker-more">
      <Button className="picker-action" disabled={busy} onClick={go}>
        {label}
      </Button>
    </div>
  );
  const closeKey = () => {
    geminiKeyClosed.current = true;
    setAdding(null);
  };
  const keyEditor = (label: string, action: string) =>
    adding === 'key' ? (
      <GeminiKey
        action={action}
        onDone={async () => {
          await look();
          closeKey();
        }}
        onCancel={closeKey}
      />
    ) : (
      <div className="picker-row picker-more">
        <Button
          ref={geminiKey}
          className="picker-action"
          disabled={busy}
          onClick={() => {
            setAdding('key');
          }}
        >
          {label}
        </Button>
      </div>
    );

  const inside = (group: ModelGroup & { found: ModelGroup['models'] }) => {
    if (!group.signedIn) {
      if (group.provider === 'gemini') return keyEditor('Add a key', 'Add key');
      return (
        <div className="picker-row">
          <span className="nw-grow settings-note">
            {state.signingIn
              ? 'Finish signing in in your browser.'
              : 'Use your ChatGPT plan for models and search.'}
          </span>
          <Button
            ref={chatGptSignIn}
            aria-disabled={busy && !state.signingIn}
            onClick={() => {
              if (state.signingIn) {
                chatGptAction.current = null;
                act(() => call('cancelSignIn'));
              } else if (!busy) {
                chatGptAction.current = 'sign-in';
                act(() => call('signInToChatGpt'));
              }
            }}
          >
            {state.signingIn ? 'Cancel sign-in' : 'Sign in to ChatGPT'}
          </Button>
        </div>
      );
    }
    const { provider } = group;
    const expanded = all === provider;
    const selected = group.models.find(({ id }) => isCurrent(group, id));
    const featured = group.models.filter(model => model.featured);
    const short = featured.length
      ? group.models.filter(
          model => model.featured || isCurrent(group, model.id),
        )
      : group.models.filter(
          ({ id }, index) => index < FEW || isCurrent(group, id),
        );
    const visible = find || expanded ? group.found : short;
    return (
      <>
        {group.canStart &&
          quiet(`Start ${group.name}`, () => {
            act(async () => {
              await call('startModelServer', { provider });
              await look();
            });
          })}
        <div role="radiogroup" aria-label={group.name}>
          {visible.map(model => row(group, model))}
        </div>
        {!find &&
          group.models.length > short.length &&
          quiet(
            expanded
              ? 'Show fewer'
              : group.cloud
                ? 'View more'
                : `Show all ${group.models.length} models`,
            () => {
              setAll(expanded ? '' : provider);
            },
          )}
        {!find && current && selected?.efforts?.length ? (
          <div className="picker-effort">
            <span className="nw-grow">Reasoning effort</span>
            <EffortPicker
              levels={selected.efforts}
              effort={current.effort}
              disabled={busy}
              onChange={effort => {
                pick({ provider, id: selected.id, effort });
              }}
            />
          </div>
        ) : null}
        {provider === 'chatgpt' && current?.provider !== provider && !find && (
          <div className="picker-row">
            <span className="nw-grow settings-note">
              Also disconnects OpenAI search.
            </span>
            <Button
              disabled={busy}
              onClick={() => {
                chatGptAction.current = 'sign-out';
                act(async () => {
                  await call('signOutOfModel', { provider });
                  await look();
                });
              }}
            >
              Sign out
            </Button>
          </div>
        )}
        {provider === 'gemini' &&
          !find &&
          keyEditor('Change your key', 'Save key')}
        {provider === 'gemini' &&
          current?.provider !== provider &&
          !find &&
          quiet('Remove your key', () => {
            act(async () => {
              await call('signOutOfModel', { provider });
              await look();
            });
          })}
        {provider === 'server' &&
          current?.provider !== provider &&
          !find &&
          quiet('Remove this server', () => {
            act(async () => {
              await call('setModelServer', { address: null });
              await look();
            });
          })}
      </>
    );
  };

  const section = (cloud: boolean) => {
    const mine = groups.filter(group => group.cloud === cloud);
    const hasServer = list?.groups.some(
      ({ provider }) => provider === 'server',
    );
    if (find && !mine.length) return null;
    return (
      <div>
        <div className="picker-title">
          <h3>{cloud ? 'In the cloud' : 'On this Mac'}</h3>
          <span>
            {cloud ? 'What agents read is sent there' : 'Free and private'}
          </span>
        </div>
        {mine.map(group => (
          <Group
            key={group.provider}
            buttonRef={group.provider === 'chatgpt' ? chatGptGroup : undefined}
            name={group.name}
            note={
              !isOpen(group.provider) && group.provider === current?.provider
                ? `Using ${current.label}`
                : group.note
            }
            open={isOpen(group.provider)}
            onFlip={() => {
              flip(group.provider);
            }}
          >
            {inside(group)}
          </Group>
        ))}
        {!cloud && !find && (
          <Group
            name="Other local options"
            note=""
            open={isOpen('other')}
            onFlip={() => {
              flip('other');
            }}
          >
            {adding === 'model' ? (
              <OneLine
                label="The model’s Hugging Face name"
                placeholder="unsloth/Qwen3.5-9B-GGUF"
                action="Download"
                onSend={async repo => {
                  await call('addModel', { repo });
                  setAdding(null);
                }}
                onCancel={() => {
                  setAdding(null);
                }}
              />
            ) : (
              <Option
                title="Another local model"
                action="Download"
                onPick={() => {
                  setAdding('model');
                }}
              />
            )}
            {adding === 'server' ? (
              <OneLine
                label="The server’s address"
                placeholder="http://127.0.0.1:8080"
                action="Add"
                onSend={async address => {
                  await call('setModelServer', { address });
                  setAdding(null);
                  setOpen({ ...open, server: true });
                  await look();
                }}
                onCancel={() => {
                  setAdding(null);
                }}
              />
            ) : (
              <Option
                title="Other server"
                action={hasServer ? 'Change the address' : 'Add an address'}
                onPick={() => {
                  setAdding('server');
                }}
              />
            )}
          </Group>
        )}
      </div>
    );
  };
  return (
    <section className="picker">
      <div className="picker-title">
        <h2>Model</h2>
        <span>
          {current
            ? `Using ${modelInWords(current)} for everything`
            : modelInWords(current)}
        </span>
      </div>
      <TextField
        type="search"
        aria-label="Search models"
        placeholder="Search models"
        value={query}
        onChange={event => {
          setQuery(event.target.value);
        }}
      />
      {issue && (
        <p className="nw-problem" role="alert">
          {issue}
        </p>
      )}
      {find && !groups.length && (
        <p className="picker-none">No models match. Try a shorter name.</p>
      )}
      {list && section(false)}
      {list && section(true)}
    </section>
  );
}

const Option = ({
  title,
  action,
  onPick,
}: {
  title: string;
  action: string;
  onPick: () => void;
}) => (
  <div className="picker-row picker-model">
    <span className="nw-grow">{title}</span>
    <Button
      className="picker-action"
      aria-label={`${title}: ${action}`}
      onClick={onPick}
    >
      {action}
    </Button>
  </div>
);

const Group = ({
  buttonRef,
  name,
  note,
  open,
  onFlip,
  children,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  name: string;
  note: string;
  open: boolean;
  onFlip: () => void;
  children: ReactNode;
}) => {
  const description = useId();
  return (
    <div>
      <div className="picker-row picker-group">
        <Button
          ref={buttonRef}
          className="picker-action"
          aria-expanded={open}
          aria-describedby={note ? description : undefined}
          onClick={onFlip}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M5 3L9 7L5 11"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              transform={open ? 'rotate(90 7 7)' : undefined}
            />
          </svg>
          <span>{name}</span>
        </Button>
        {note && (
          <span className="picker-note" id={description}>
            {note}
          </span>
        )}
      </div>
      {open && children}
    </div>
  );
};
