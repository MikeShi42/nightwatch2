import {
  createModels,
  getSupportedThinkingLevels,
  type Credential,
  type CredentialStore,
  type Model,
  type Provider,
} from '@earendil-works/pi-ai';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import type { ModelChoice, ModelGroup } from '@nightwatch/shared';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import * as v from 'valibot';
// Import the ChatGPT handler directly from the pinned pi-ai build for Electron.
import { openaiChatGPTOAuth } from '../../node_modules/@earendil-works/pi-ai/dist/auth/oauth/openai-chatgpt.js';
import { systemClock, type Clock } from '../clock.ts';
import type { Secrets } from '../keychain.ts';
import type { OpenModel, Place } from './source.ts';

const exec = promisify(execFile);

type Cloud = 'chatgpt' | 'gemini';
/** Pi's names for them. */
const piId = { chatgpt: 'openai', gemini: 'google' } as const;
const names = { chatgpt: 'ChatGPT', gemini: 'Gemini' } as const;
const planModels = v.object({
  models: v.array(v.object({ slug: v.string(), visibility: v.string() })),
});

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

/** Google's current models, in its own order, and what each is good at. */
const geminiNotes = {
  'gemini-4-carbon': 'Most capable, slower',
  'gemini-4-neon': 'Capable',
  'gemini-helium': 'Recommended, fast',
  'gemini-3.5-flash-lite': 'Fastest, cheapest',
};
/** Google's models that can't do an agent's work. */
const notForAgents = /^deep-research|robotics/;

/** The reasoning levels a model really has. */
const effortsOf = (model: Model<never>) =>
  model.reasoning
    ? getSupportedThinkingLevels(model).filter(
        level =>
          // ChatGPT sends these as "low", which is already there.
          !(level === 'minimal' && model.thinkingLevelMap?.minimal === 'low') &&
          // Google refuses to turn reasoning off for this one.
          !(level === 'off' && model.id === 'gemini-2.5-pro'),
      )
    : [];

/** Chat models worth showing, with the current ones first. */
function choices(cloud: Cloud, models: Model<never>[]): ModelChoice[] {
  const choice = (id: string, label: string, note: string): ModelChoice => ({
    id,
    label,
    note,
    size: null,
    ready: 'yes',
  });
  const sorted = models
    .filter(({ id }) => !notForAgents.test(id))
    .sort(newestFirst);
  const newest = version(sorted[0]?.name ?? '');
  const isOlder = (name: string) =>
    Number(version(name).split('.')[0]) < Number(newest.split('.')[0]);
  if (cloud === 'gemini')
    return [
      ...Object.entries(geminiNotes).flatMap(([id, note]) =>
        models
          .filter(model => model.id === id)
          .map(model => ({
            ...choice(id, model.name, note),
            efforts: effortsOf(model),
            best: id === 'gemini-helium',
            featured: true,
          })),
      ),
      ...sorted
        .filter(({ id }) => !(id in geminiNotes))
        .map(model => ({
          ...choice(model.id, model.name, isOlder(model.name) ? 'Older' : ''),
          efforts: effortsOf(model),
        })),
    ];
  const usual = usualChatGpt(sorted);
  const featured = ['Astra', 'Sol', 'Terra', 'Luna']
    .map(family => sorted.find(({ name }) => name.endsWith(` ${family}`)))
    .filter(model => model !== undefined);
  return [
    ...featured,
    ...sorted.filter(model => !featured.includes(model)),
  ].map(model => {
    const { id, name, cost } = model;
    const recommended = id === usual?.id;
    const note = recommended
      ? 'Recommended'
      : isOlder(name)
        ? 'Older'
        : cost.output >= 40
          ? 'Most capable, uses the most of your plan'
          : cost.output >= 10
            ? 'Capable'
            : cost.output >= 5
              ? 'Faster'
              : 'Fastest, uses the least of your plan';
    return {
      ...choice(id, name, note),
      best: recommended,
      featured: featured.includes(model),
      efforts: effortsOf(model),
    };
  });
}

/** Where everyone starts: the newest Sol. */
const usualChatGpt = (models: Model<never>[]) =>
  models.filter(({ name }) => / Sol$/.test(name)).sort(newestFirst)[0] ??
  [...models].sort(newestFirst)[0];

export class CloudModels {
  #models;
  #secrets: Secrets;
  #openPage: (url: string) => Promise<unknown>;
  #checkKey: (key: string) => Promise<void>;
  #request: typeof fetch;
  #clock: Clock;
  #planCatalog?: { until: number; models: Promise<Model<never>[]> };

  constructor(options: {
    secrets: Secrets;
    openPage?: (url: string) => Promise<unknown>;
    checkKey?: (key: string) => Promise<void>;
    providers?: Provider[];
    request?: typeof fetch;
    clock?: Clock;
  }) {
    this.#secrets = options.secrets;
    this.#models = createModels({
      credentials: new KeychainCredentials(options.secrets),
      // Keys in the environment belong to other programs.
      authContext: {
        env: () => Promise.resolve(undefined),
        fileExists: () => Promise.resolve(false),
      },
    });
    const openai = openaiProvider();
    for (const provider of options.providers ?? [
      { ...openai, auth: { oauth: openaiChatGPTOAuth } },
      googleProvider(),
    ])
      this.#models.setProvider(provider);
    this.#openPage = options.openPage ?? (url => exec('open', [url]));
    this.#checkKey = options.checkKey ?? checkGeminiKey;
    this.#request = options.request ?? fetch;
    this.#clock = options.clock ?? systemClock;
  }

  #signedIn = async (provider: string) =>
    Boolean(await this.#models.checkAuth(provider).catch(() => undefined));

  /** Exact models only. What a "latest" alias runs can change on its own. */
  #catalog = (provider: string) =>
    this.#models
      .getModels(provider)
      .filter(({ id }) => !id.endsWith('-latest')) as Model<never>[];

  async #modelsOnPlan(token: string) {
    if (this.#planCatalog && this.#planCatalog.until > this.#clock.now())
      return this.#planCatalog.models;
    const models = this.#request('https://api.openai.com/v1/models', {
      redirect: 'error',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    }).then(async response => {
      if (!response.ok)
        throw new Error('ChatGPT didn’t return its available models.');
      const { models } = v.parse(planModels, await response.json());
      const visible = new Set(
        models
          .filter(model => model.visibility === 'list')
          .map(model => model.slug),
      );
      return this.#catalog(piId.chatgpt).filter(model => visible.has(model.id));
    });
    const catalog = { until: this.#clock.now() + 5 * 60_000, models };
    this.#planCatalog = catalog;
    try {
      return await models;
    } catch (error) {
      if (this.#planCatalog === catalog) this.#planCatalog = undefined;
      throw error;
    }
  }

  async #available(provider: string, signedIn: boolean) {
    if (provider === piId.chatgpt && signedIn) {
      const auth = await this.#models.getAuth(provider).catch(() => undefined);
      if (auth?.auth.apiKey) {
        const models = await this.#modelsOnPlan(auth.auth.apiKey).catch(
          () => undefined,
        );
        if (models) return models;
      }
    }
    return this.#catalog(provider);
  }

  place(cloud: Cloud): Place {
    const providerId = piId[cloud];
    return {
      list: async (): Promise<ModelGroup> => {
        const signedIn = await this.#signedIn(providerId);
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
          models: choices(cloud, await this.#available(providerId, signedIn)),
        };
      },
      open: async (id): Promise<OpenModel> => {
        if (!(await this.#signedIn(providerId)))
          throw new Error(
            cloud === 'chatgpt'
              ? 'Sign in to ChatGPT again.'
              : 'Add your Gemini key again.',
          );
        const catalog = await this.#available(providerId, true);
        const model = catalog.find(each => each.id === id);
        const provider = this.#models.getProvider(providerId);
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
                resolve: () => this.#models.getAuth(providerId),
              },
            },
          },
        };
      },
    };
  }

  async signInToChatGpt(signal: AbortSignal) {
    const savedDevice = await this.#secrets.read('openai-device');
    const device = savedDevice ?? randomUUID();
    if (!savedDevice) await this.#secrets.write('openai-device', device);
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
          prompt: asked => never(asked.signal),
          notify: event => {
            if (event.type === 'auth_url') void this.#openPage(event.url);
          },
        },
        { agentName: 'Nightwatch', getDeviceId: () => device },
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
    this.#planCatalog = undefined;
  }

  async addGeminiKey(key: string) {
    await this.#checkKey(key);
    await this.#models.login(piId.gemini, 'api_key', {
      prompt: () => Promise.resolve(key),
      notify: () => undefined,
    });
  }

  async signOut(cloud: Cloud) {
    await this.#models.logout(piId[cloud]);
    if (cloud === 'chatgpt') this.#planCatalog = undefined;
  }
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
