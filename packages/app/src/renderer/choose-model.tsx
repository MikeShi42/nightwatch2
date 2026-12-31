import { UnstyledButton } from '@mantine/core';
import { Button, Moon } from '@nightwatch/components';
import type { AppState, ModelRef } from '@nightwatch/shared';
import { useState, type ReactNode } from 'react';
import { GeminiKey, gigabytes, useModels } from './models.tsx';
import { OvernightCapacity } from './overnight-capacity.tsx';
import { call } from './store.ts';
import { useAction } from './use-action.ts';

type Way = 'own' | 'have' | 'chatgpt' | 'gemini';
interface Row extends ModelRef {
  label: string;
  note: string;
  size: string;
  off: boolean;
}

/** The first question, before there is anyone to chat with. */
export function ChooseModel({ state }: { state: AppState }) {
  const { list, look } = useModels(state);
  const [way, setWay] = useState<Way>('own');
  const [picked, setPicked] = useState<Partial<Record<Way, string>>>({});
  const [pasting, setPasting] = useState(false);
  const { busy, problem, act } = useAction();
  const groups = list?.groups ?? [];
  const stopped = groups.filter(group => group.canStart && !group.cloud);
  const cloud = (provider: Way) =>
    groups.find(group => group.provider === provider);

  const chatGpt = cloud('chatgpt');
  const chatGptModel = chatGpt?.signedIn
    ? chatGpt.models.find(model => model.best)
    : undefined;
  const own = groups.find(({ provider }) => provider === 'nightwatch');
  const rows: Partial<Record<Way, Row[]>> = {
    own: (own?.models ?? []).map(model => ({
      provider: 'nightwatch',
      id: model.id,
      label: model.label,
      note:
        model.ready === 'too big'
          ? ''
          : model.best
            ? `${model.note}. Best fit for this Mac.`
            : model.note,
      size:
        model.ready === 'too big'
          ? model.note
          : model.ready === 'yes'
            ? 'Downloaded'
            : gigabytes(model.size ?? 0),
      off: model.ready === 'too big',
    })),
    have: groups
      .filter(
        group =>
          !['nightwatch', 'chatgpt', 'gemini'].includes(group.provider) &&
          group.models.length,
      )
      .flatMap(group =>
        group.models.map(model => ({
          provider: group.provider,
          id: model.id,
          label: model.label,
          note: `In ${group.name}`,
          size: model.size ? gigabytes(model.size) : '',
          off: false,
        })),
      ),
  };
  const found = rows.have?.length ?? 0;
  const keyOf = ({ provider, id }: ModelRef) => `${provider}/${id}`;
  const options = rows[way]?.filter(({ off }) => !off) ?? [];
  const best = own?.models.find(model => model.best)?.id;
  const model =
    options.find(row => keyOf(row) === picked[way]) ??
    (way === 'own' ? options.find(({ id }) => id === best) : undefined) ??
    options[0];
  const missing =
    own?.models.find(({ id }) => id === model?.id)?.ready === 'download';

  const ways = [
    {
      way: 'own',
      title: 'Download a model',
      side: '',
      note: 'Private and free. Puts your Mac’s idle time to work.',
      intro: `We picked the best fit for this Mac’s ${list?.memory ?? ''} GB of memory.`,
    },
    {
      way: 'have',
      title: 'Use a model you already have',
      side: `${found} found`,
      note: 'Private and free. Nothing to download.',
      intro: 'Found on this Mac:',
    },
    {
      way: 'chatgpt',
      title: 'ChatGPT',
      side: 'Your subscription',
      note: 'Faster. What agents read is sent to OpenAI.',
      intro: '',
    },
    {
      way: 'gemini',
      title: 'Gemini',
      side: 'Your API key',
      note: 'Faster, pay as you go. What agents read is sent to Google.',
      intro: '',
    },
  ] satisfies {
    way: Way;
    title: string;
    side: string;
    note: string;
    intro: string;
  }[];

  const choose = (ref: ModelRef) => {
    act(() => call('chooseModel', { provider: ref.provider, id: ref.id }));
  };
  const chooseGemini = () =>
    call('chooseModel', { provider: 'gemini', id: 'gemini-flash-latest' });
  const next =
    way === 'chatgpt'
      ? chatGptModel
        ? {
            label: 'Use ChatGPT',
            note: `You’re signed in. Starts with ${chatGptModel.label}.`,
            go: () => {
              choose({ provider: 'chatgpt', id: chatGptModel.id });
            },
          }
        : {
            label: 'Sign in to ChatGPT',
            note: 'Opens your browser. Needs Plus or Pro.',
            go: () => {
              act(() => call('signInToChatGpt'));
            },
          }
      : way === 'gemini'
        ? cloud('gemini')?.signedIn
          ? {
              label: 'Use Gemini',
              note: 'Your key is in the Keychain.',
              go: () => {
                act(chooseGemini);
              },
            }
          : {
              label: 'Add a key',
              note: 'You paste it on the next screen.',
              go: () => {
                setPasting(true);
              },
            }
        : model && {
            label: busy
              ? `Loading ${model.label}`
              : `${missing && way === 'own' ? 'Download' : 'Use'} ${model.label}`,
            note:
              missing && way === 'own'
                ? `${model.size}. You can keep going while it downloads.`
                : '',
            go: () => {
              choose(model);
            },
          };
  const failed =
    problem ?? state.problems.find(({ id }) => id === 'chatgpt')?.detail;

  if (pasting)
    return (
      <Page>
        <div>
          <Moon size={26} />
          <h1>Paste your Gemini key</h1>
          <p>
            Make one at{' '}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
            >
              aistudio.google.com/apikey
            </a>
            . It’s kept in your Mac’s Keychain, and you pay Google for what your
            agents use.
          </p>
        </div>
        <GeminiKey
          onDone={async () => {
            await look();
            await chooseGemini();
          }}
          onCancel={() => {
            setPasting(false);
          }}
        />
      </Page>
    );
  return (
    <Page
      intro={
        <header className="choose-intro">
          <Moon size={26} />
          <h1>Where should your agents think?</h1>
          <p>Nightwatch works while you’re away. You can change this later.</p>
        </header>
      }
      preview={list ? <OvernightCapacity {...list} /> : null}
    >
      <div className="choices">
        {ways
          .filter(
            each => each.way !== 'have' || found > 0 || stopped.length > 0,
          )
          .map(each => {
            const open = each.way === way;
            const models = open ? rows[each.way] : undefined;
            return (
              <div className="choice" data-open={open} key={each.way}>
                <UnstyledButton
                  type="button"
                  className="choice-head"
                  aria-pressed={open}
                  onClick={() => {
                    setWay(each.way);
                  }}
                >
                  <span>
                    <strong>{each.title}</strong>
                    <span>{each.side}</span>
                  </span>
                  <span>{each.note}</span>
                </UnstyledButton>
                {models && (
                  <div
                    className="choice-models"
                    role="radiogroup"
                    aria-label="Model"
                  >
                    {list && <p>{each.intro}</p>}
                    {models.map(row => (
                      <UnstyledButton
                        type="button"
                        key={keyOf(row)}
                        role="radio"
                        aria-checked={model && keyOf(row) === keyOf(model)}
                        disabled={row.off}
                        onClick={() => {
                          setPicked({ ...picked, [way]: keyOf(row) });
                        }}
                      >
                        <span className="ring" />
                        <span className="nw-grow">
                          <span>{row.label}</span>
                          {row.note && <small>{row.note}</small>}
                        </span>
                        <span className="size">{row.size}</span>
                      </UnstyledButton>
                    ))}
                  </div>
                )}
                {open &&
                  each.way === 'have' &&
                  stopped.map(({ provider, name }) => (
                    <Button
                      key={provider}
                      kind="quiet"
                      disabled={busy}
                      onClick={() => {
                        act(async () => {
                          await call('startModelServer', { provider });
                          await look();
                        });
                      }}
                    >
                      Start {name}
                    </Button>
                  ))}
              </div>
            );
          })}
      </div>
      <div className="choose-end">
        {state.signingIn ? (
          <>
            <span className="nw-grow">Finish signing in in your browser.</span>
            <Button
              kind="quiet"
              onClick={() => {
                act(() => call('cancelSignIn'));
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          next && (
            <>
              <Button kind="main" disabled={busy} onClick={next.go}>
                {next.label}
              </Button>
              <span className="choose-note">{next.note}</span>
            </>
          )
        )}
      </div>
      {failed && !state.signingIn && (
        <p className="nw-problem" role="alert">
          {failed}
        </p>
      )}
    </Page>
  );
}

const Page = ({
  children,
  intro,
  preview,
}: {
  children: ReactNode;
  intro?: ReactNode;
  preview?: ReactNode;
}) => (
  <div className="app-empty">
    <div className="titlebar" />
    {preview === undefined ? (
      <main className="choose">{children}</main>
    ) : (
      <main className="choose choose-with-capacity">
        <div className="choose-layout">
          {intro}
          <div className="choose-flow">{children}</div>
          <div className="choose-preview">{preview}</div>
        </div>
      </main>
    )}
  </div>
);
