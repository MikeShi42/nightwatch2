import {
  createModels,
  getSupportedThinkingLevels,
  type Credential,
  type CredentialStore,
  type Model,
  type Provider,
} from '@earendil-works/pi-ai';
import { registerBunOAuthFlows } from '@earendil-works/pi-ai/bun-oauth';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import type { ModelChoice, ModelGroup } from '@nightwatch/shared';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Secrets } from '../keychain.ts';
import type { OpenModel, Place } from './source.ts';

const exec = promisify(execFile);
// Pi loads its sign-ins by file name, which doesn't survive bundling.
registerBunOAuthFlows();

type Cloud = 'chatgpt' | 'gemini';
/** Pi's names for them. */
const piId = { chatgpt: 'openai-codex', gemini: 'google' } as const;
const names = { chatgpt: 'ChatGPT', gemini: 'Gemini' } as const;

/** Pi's credential store, kept in the Keychain. One change at a time. */
export class KeychainCredentials implements CredentialStore {
  #secrets: Secrets;
  #known = new Map<string, Credential | undefined>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(secrets: Secrets) {
    this.#secrets = secrets;
  }

  async read(id: string) {
    if (!this.#known.has(id)) {
      const text = await this.#secrets.read(id);
      this.#known.set(id, text ? (JSON.parse(text) as Credential) : undefined);
    }
    return this.#known.get(id);
  }

  async list() {
    const found = await Promise.all(
      Object.values(piId).map(async providerId => {
        const credential = await this.read(providerId);
        return credential && { providerId, type: credential.type };
      }),
    );
    return found.filter(each => each !== undefined);
  }

  #next<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#queue.then(work);
    this.#queue = done.catch(() => undefined);
    return done;
  }

  modify = (
    id: string,
    change: (now: Credential | undefined) => Promise<Credential | undefined>,
  ) =>
    this.#next(async () => {
      const now = await this.read(id);
      const next = await change(now);
      if (!next) return now;
      await this.#secrets.write(id, JSON.stringify(next));
      this.#known.set(id, next);
      return next;
    });

  delete = (id: string) =>
    this.#next(async () => {
      await this.#secrets.write(id, undefined);
      this.#known.set(id, undefined);
    });
}

const version = (name: string) => /\d+(?:\.\d+)*/.exec(name)?.[0] ?? '0';
const versions = new Intl.Collator('en', { numeric: true });
const newestFirst = (a: Model<never>, b: Model<never>) =>
  versions.compare(version(b.name), version(a.name)) ||
  b.cost.output - a.cost.output;

/** Chat models worth showing, with the current ones first. */
function choices(cloud: Cloud, models: Model<never>[]): ModelChoice[] {
  const choice = (id: string, label: string, note: string): ModelChoice => ({
    id,
    label,
    note,
    size: null,
    ready: 'yes',
  });
  if (cloud === 'gemini')
    return [
      choice('gemini-flash-latest', 'Gemini Flash', 'Fast, always the newest'),
      choice('gemini-pro-latest', 'Gemini Pro', 'Slower, most capable'),
      choice('gemini-flash-lite-latest', 'Gemini Flash Lite', 'Cheapest'),
      ...models
        .filter(({ id }) => /^gemini-[\d.]+-(?!.*(preview|robotics))/.test(id))
        .sort(newestFirst)
        .map(({ id, name }) => choice(id, name, '')),
    ];
  const usual = usualChatGpt(models);
  const sorted = [...models].sort(newestFirst);
  const newest = version(sorted[0]?.name ?? '');
  const featured = ['Astra', 'Sol', 'Terra', 'Luna']
    .map(family => sorted.find(({ name }) => name.endsWith(` ${family}`)))
    .filter(model => model !== undefined);
  return [
    ...featured,
    ...sorted.filter(model => !featured.includes(model)),
  ].map(model => {
    const { id, name, cost, reasoning, thinkingLevelMap } = model;
    const recommended = id === usual?.id;
    const note = recommended
      ? 'Recommended, moves to each newer Sol'
      : Number(version(name).split('.')[0]) < Number(newest.split('.')[0])
        ? 'Older'
        : cost.output >= 40
          ? 'Most capable, uses the most of your plan'
          : cost.output >= 10
            ? 'Capable'
            : cost.output >= 5
              ? 'Faster'
              : 'Fastest, uses the least of your plan';
    return {
      ...choice(recommended ? 'best' : id, name, note),
      featured: featured.includes(model),
      efforts: reasoning
        ? getSupportedThinkingLevels(model).filter(
            level => level !== 'minimal' || thinkingLevelMap?.minimal !== 'low',
          )
        : [],
    };
  });
}

/** Where everyone starts: the newest Sol. */
const usualChatGpt = (models: Model<never>[]) =>
  models.filter(({ name }) => / Sol$/.test(name)).sort(newestFirst)[0];

export class CloudModels {
  #models;
  #openPage: (url: string) => Promise<unknown>;
  #checkKey: (key: string) => Promise<void>;

  constructor(options: {
    secrets: Secrets;
    openPage?: (url: string) => Promise<unknown>;
    checkKey?: (key: string) => Promise<void>;
    providers?: Provider[];
  }) {
    this.#models = createModels({
      credentials: new KeychainCredentials(options.secrets),
      // Keys in the environment belong to other programs.
      authContext: {
        env: () => Promise.resolve(undefined),
        fileExists: () => Promise.resolve(false),
      },
    });
    for (const provider of options.providers ?? [
      openaiCodexProvider(),
      googleProvider(),
    ])
      this.#models.setProvider(provider);
    this.#openPage = options.openPage ?? (url => exec('open', [url]));
    this.#checkKey = options.checkKey ?? checkGeminiKey;
  }

  #signedIn = async (cloud: Cloud) =>
    Boolean(await this.#models.checkAuth(piId[cloud]).catch(() => undefined));

  #catalog = (cloud: Cloud) =>
    [...this.#models.getModels(piId[cloud])] as Model<never>[];

  place(cloud: Cloud): Place {
    return {
      list: async (): Promise<ModelGroup> => {
        const signedIn = await this.#signedIn(cloud);
        return {
          provider: cloud,
          name: names[cloud],
          note:
            cloud === 'chatgpt'
              ? signedIn
                ? 'Your subscription, counts toward your plan'
                : 'Your subscription'
              : 'Your API key',
          cloud: true,
          signedIn,
          models: choices(cloud, this.#catalog(cloud)),
        };
      },
      open: async (id): Promise<OpenModel> => {
        if (!(await this.#signedIn(cloud)))
          throw new Error(
            cloud === 'chatgpt'
              ? 'Sign in to ChatGPT again.'
              : 'Add your Gemini key again.',
          );
        const catalog = this.#catalog(cloud);
        const real = id === 'best' ? usualChatGpt(catalog)?.id : id;
        const model = catalog.find(each => each.id === real);
        const provider = this.#models.getProvider(piId[cloud]);
        if (!model || !provider)
          throw new Error(`${names[cloud]} no longer has that model.`);
        return {
          id: model.id,
          label: `${names[cloud]}, ${model.name}`,
          provider: {
            ...provider,
            // Agents run on another set of models, which can't see our store.
            auth: {
              apiKey: {
                name: names[cloud],
                resolve: () => this.#models.getAuth(piId[cloud]),
              },
            },
          },
        };
      },
    };
  }

  async signInToChatGpt(signal: AbortSignal) {
    const never = (given: AbortSignal | undefined) =>
      new Promise<string>((_resolve, reject) => {
        const stop = () => {
          reject(new Error('The sign-in was cancelled.'));
        };
        for (const each of [given, signal]) {
          if (each?.aborted) stop();
          each?.addEventListener('abort', stop, { once: true });
        }
      });
    await this.#models
      .login(
        piId.chatgpt,
        'oauth',
        {
          signal,
          prompt: asked =>
            asked.type === 'select'
              ? Promise.resolve('browser')
              : never(asked.signal),
          notify: event => {
            if (event.type === 'auth_url') void this.#openPage(event.url);
          },
        },
        { agentName: 'nightwatch' },
      )
      .catch((error: unknown) => {
        // OpenAI's own answer can hold parts of a token, so it isn't shown.
        throw new Error(
          signal.aborted
            ? 'The sign-in was cancelled.'
            : 'ChatGPT didn’t finish signing in. Try again. It needs Plus or Pro.',
          { cause: error instanceof Error ? error.name : undefined },
        );
      });
  }

  async addGeminiKey(key: string) {
    await this.#checkKey(key);
    await this.#models.login(piId.gemini, 'api_key', {
      prompt: () => Promise.resolve(key),
      notify: () => undefined,
    });
  }

  signOut = (cloud: Cloud) => this.#models.logout(piId[cloud]);
}

async function checkGeminiKey(key: string) {
  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(15_000),
    },
  ).catch(() => {
    throw new Error('Google can’t be reached right now. Try again.');
  });
  if (!response.ok)
    throw new Error(
      'Google didn’t accept that key. Check it and paste it again.',
    );
}
