import {
  createModels,
  createProvider,
  lazyStream,
  type Api,
  type AssistantMessage,
  type Context,
  type Model,
  type Provider,
  type SimpleStreamOptions,
  type TranscriptContext,
} from '@earendil-works/pi-ai';
import type {
  Download,
  ModelEffort,
  ModelList,
  ModelRef,
} from '@nightwatch/shared';
import { accessTo } from '../actions.ts';
import { hostedSearch, type SearchActivity } from '../web/openai-search.ts';
import type { Clock } from '../clock.ts';
import type { Files } from '../files.ts';
import type { Store } from '../store.ts';
import { CutOff } from './download.ts';
import { modelLabel } from './ollama.ts';
import { serverAddress } from './servers.ts';
import type { ModelSettings, ModelSource } from './source.ts';

/** How long to leave a broken connection before trying the download again. */
const RETRY_AFTER = 5 * 60_000;

type RecordSearch = (
  agentId: string,
  id: string,
  activity: SearchActivity,
) => void;
interface Wanted {
  ref: ModelRef;
  label: string;
  total: number;
}

export interface ReplyUse {
  agentId: string;
  provider: string;
  model: string;
  input: number;
  cached: number;
  output: number;
}

/** Every agent's instructions, and its helper's, start with who it is. */
const idIn = (text: string) => /^You are [^\n]*\[([\w-]+)\]/.exec(text)?.[1];

const effortsKey = (provider: string, id: string) =>
  `efforts:${provider}/${id}`;
const keyOf = ({ provider, id }: ModelRef) => `${provider}/${id}`;
const serverKeyOf = (ref: ModelRef, settings: ModelSettings) =>
  ref.provider === 'server'
    ? JSON.stringify([settings.modelServer, settings.modelServerStartup])
    : undefined;
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Which model is in use, and everything it takes to change that. */
export class ModelDesk {
  #source: ModelSource;
  #recordSearch: RecordSearch;
  #files: Files;
  #store: Store;
  #clock: Clock;
  #useProvider: (provider: Provider) => void;
  #changed: () => void;
  #track: (work: Promise<unknown>) => void;
  #used: (use: ReplyUse) => void;
  /** Which agent each conversation belongs to. */
  #speakers = new Map<string, string>();
  /** The real ones, for what the stand-in was asked. */
  #loaded = createModels();

  #inUse: {
    key: string;
    serverKey: string | undefined;
    spec: string;
    model: Model<Api> | undefined;
  } | null = null;
  #loading: Promise<boolean> | undefined;
  #download: (Download & { retryAt: number | null }) | undefined;
  #stopDownload: AbortController | undefined;
  #stopSignIn: AbortController | undefined;

  constructor(options: {
    source: ModelSource;
    recordSearch: RecordSearch;
    files: Files;
    store: Store;
    clock: Clock;
    useProvider: (provider: Provider) => void;
    changed: () => void;
    /** Follows work nobody waits for. */
    track: (work: Promise<unknown>) => void;
    /** Called after each reply, with the tokens it took. */
    used: (use: ReplyUse) => void;
  }) {
    this.#source = options.source;
    this.#recordSearch = options.recordSearch;
    this.#files = options.files;
    this.#store = options.store;
    this.#clock = options.clock;
    this.#useProvider = options.useProvider;
    this.#changed = options.changed;
    this.#track = options.track;
    this.#used = options.used;
  }

  #chosen = () => this.#files.settings().model;
  #wanted = () => this.#store.get<Wanted | null>('download', null);
  #waitsForDownload = () => {
    const [chosen, wanted] = [this.#chosen(), this.#wanted()];
    return chosen && wanted && keyOf(chosen) === keyOf(wanted.ref)
      ? wanted
      : null;
  };

  /** What agents ask Flue for. */
  spec(): string {
    const chosen = this.#chosen();
    return this.#inUse?.spec ?? (chosen ? keyOf(chosen) : '');
  }

  /** Many models on a Mac only read. */
  seesPictures = () => this.#inUse?.model?.input.includes('image') ?? false;

  state() {
    const chosen = this.#chosen();
    const download = this.#download;
    return {
      model: chosen && {
        ...chosen,
        label: this.#store.get('modelLabel', modelLabel(chosen.id)),
      },
      download: download
        ? {
            id: download.id,
            label: download.label,
            done: download.done,
            total: download.total,
            problem: download.problem,
          }
        : null,
      signingIn: this.#stopSignIn !== undefined,
    };
  }

  async list(): Promise<ModelList> {
    const list = await this.#source.list(this.#files.settings());
    const spent = this.#store.get<number>(this.#month(), 0);
    return {
      ...list,
      groups: list.groups.map(group => ({
        ...group,
        note:
          group.provider === 'gemini' && group.signedIn && spent >= 0.005
            ? `${group.note}, $${spent.toFixed(2)} this month`
            : group.note,
        models: group.models.map(listed => {
          const efforts =
            listed.efforts ??
            this.#store.get<ModelEffort[] | null>(
              effortsKey(group.provider, listed.id),
              null,
            );
          const model = efforts ? { ...listed, efforts } : listed;
          const speed = this.#store.get<number>(
            `speed:${group.provider}/${model.id}`,
            0,
          );
          return speed && !group.cloud
            ? { ...model, note: `${speed} tokens a second` }
            : model;
        }),
      })),
    };
  }

  /** The one to start with in a place that suggests one. */
  async recommended(provider: ModelRef['provider']): Promise<ModelRef> {
    const { groups } = await this.#source.list(this.#files.settings());
    const model = groups
      .find(group => group.provider === provider)
      ?.models.find(({ best }) => best);
    if (!model) throw new Error('There is no model to use. Pick another one.');
    return { provider, id: model.id };
  }

  async start(provider: ModelRef['provider']) {
    if (!this.#source.start)
      throw new Error('Nightwatch can’t start that server.');
    await this.#source.start(provider, this.#files.settings());
  }

  async choose(ref: ModelRef, manual = false) {
    const settings = this.#files.settings();
    const findGroup = async () =>
      (await this.list()).groups.find(
        ({ provider }) => provider === ref.provider,
      );
    let group = await findGroup();
    // It may have stopped between showing the picker and choosing a model.
    if (group?.canStart && (manual || settings.autoStartModelServer)) {
      await this.start(ref.provider);
      group = await findGroup();
    }
    const model = group?.models.find(({ id }) => id === ref.id);
    if (!model) throw new Error('That model is no longer there.');
    if (ref.effort && !model.efforts?.includes(ref.effort))
      throw new Error('That effort level isn’t available for this model.');
    if (model.ready === 'too big')
      throw new Error(`${model.label} won’t fit in this Mac’s memory.`);
    if (model.ready === 'yes') {
      await this.#open(ref, manual);
      this.#use(ref);
      // Picking another one is a change of mind about the download.
      if (this.#wanted()) this.cancelDownload();
      return;
    }
    this.cancelDownload();
    this.#store.set('download', {
      ref,
      label: model.label,
      total: model.size ?? 0,
    } satisfies Wanted);
    // Without a model yet, setup goes on and agents wait for this one.
    if (!this.#chosen()) {
      this.#use(ref);
      this.#store.set('modelLabel', model.label);
    }
    this.resumeDownload(manual);
  }

  #use(model: ModelRef) {
    this.#files.updateSettings(settings => ({ ...settings, model }));
  }

  async #open(ref: ModelRef, manual = false) {
    const settings = this.#files.settings();
    const serverKey = serverKeyOf(ref, settings);
    const { provider, id, label, efforts } = await this.#source.open(
      ref,
      settings,
      {
        manual,
        automatic: () => {
          const current = this.#files.settings();
          return (
            current.autoStartModelServer &&
            serverKeyOf(ref, current) === serverKey
          );
        },
      },
    );
    const observed = this.#observed(ref, provider, label);
    this.#useProvider(observed);
    this.#loaded.setProvider(observed);
    this.#inUse = {
      key: keyOf(ref),
      serverKey,
      spec: `${provider.id}/${id}`,
      model: this.#loaded.getModel(provider.id, id),
    };
    this.#store.set('modelLabel', label);
    if (efforts) this.#store.set(effortsKey(ref.provider, ref.id), efforts);
    this.#files.clearProblem('model');
  }

  /**
   * Conversations can't be opened without knowing their model, and loading it
   * takes a while or fails. So this takes its place until then, and only a
   * reply that was cut off has to wait.
   */
  standIn() {
    const chosen = this.#chosen();
    if (!chosen || this.#inUse) return;
    const { provider: place, id } = chosen;
    const reply = (
      model: Model<'later'>,
      context: TranscriptContext,
      given: SimpleStreamOptions | undefined,
    ) =>
      lazyStream(
        model,
        async () => {
          await this.need();
          const real = this.#inUse?.model;
          if (!real) throw new Error('The model isn’t available.');
          // Its key is looked up again for the real one.
          const options = { ...given };
          delete options.apiKey;
          delete options.headers;
          return this.#loaded.streamSimple(real, context, options);
        },
        undefined,
        given?.signal,
      );
    this.#useProvider(
      createProvider({
        id: place,
        auth: {
          apiKey: {
            name: 'Not loaded yet',
            resolve: () => Promise.resolve({ auth: { apiKey: 'later' } }),
          },
        },
        models: [
          {
            id,
            name: id,
            api: 'later',
            provider: place,
            baseUrl: 'http://127.0.0.1',
            reasoning: false,
            input: ['text'],
            contextWindow: 200_000,
            maxTokens: 4096,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          },
        ],
        api: { stream: reply, streamSimple: reply },
      }),
    );
  }

  /** Loads the chosen model if it isn't, so one bad moment isn't for good. */
  ready(): Promise<boolean> {
    const settings = this.#files.settings();
    const chosen = settings.model;
    if (!chosen) return Promise.resolve(false);
    if (
      this.#inUse?.key === keyOf(chosen) &&
      this.#inUse.serverKey === serverKeyOf(chosen, settings)
    )
      return Promise.resolve(true);
    if (this.#waitsForDownload()) return Promise.resolve(false);
    return (this.#loading ??= this.#open(chosen)
      .then(() => true)
      .catch((error: unknown) => {
        this.#files.reportProblem({
          id: 'model',
          title: 'The model isn’t available',
          detail: message(error),
        });
        return false;
      })
      .finally(() => {
        this.#loading = undefined;
        this.#changed();
      }));
  }

  async need() {
    if (await this.ready()) return;
    if (!this.#chosen()) throw new Error('Pick a model in Settings first.');
    const waiting = this.#waitsForDownload();
    if (waiting) throw new Error(`${waiting.label} is still downloading.`);
    const problem = this.#files.problems().find(({ id }) => id === 'model');
    throw new Error(problem?.detail ?? 'The model isn’t available.');
  }

  /** One short text from the model, without tools or a conversation. */
  async write(
    instructions: string,
    text: string,
    signal: AbortSignal,
  ): Promise<string> {
    await this.need();
    const model = this.#inUse?.model;
    if (!model) throw new Error('The model isn’t available.');
    const reply = await this.#loaded
      .streamSimple(
        model,
        {
          messages: [
            {
              role: 'system',
              content: '',
              sections: { instructions },
              timestamp: this.#clock.now(),
            },
            { role: 'user', content: text, timestamp: this.#clock.now() },
          ],
        },
        { signal },
      )
      .result();
    if (reply.stopReason !== 'stop')
      throw new Error(reply.errorMessage ?? 'The model stopped too early.');
    return reply.content
      .flatMap(part => (part.type === 'text' ? [part.text] : []))
      .join('');
  }

  /** Starts it, or carries on after a restart or a lost connection. */
  resumeDownload(manual = false) {
    const wanted = this.#wanted();
    if (!wanted) return;
    if (this.#download && this.#download.problem === null) return;
    const { ref, label, total } = wanted;
    const stop = new AbortController();
    const download = {
      id: ref.id,
      label,
      done: this.#download?.done ?? 0,
      total,
      problem: null as string | null,
      retryAt: null as number | null,
    };
    this.#stopDownload = stop;
    this.#download = download;
    this.#changed();
    let shown = -1;
    const progress = (done: number) => {
      download.done = done;
      const step = Math.floor((done / total) * 200);
      if (step === shown) return;
      shown = step;
      this.#changed();
    };
    const work = async () => {
      try {
        await this.#source.download(ref.id, this.#files.settings(), {
          signal: stop.signal,
          progress,
        });
        if (stop.signal.aborted) return;
        this.#store.set('download', null);
        this.#download = undefined;
        await this.#open(ref, manual);
        this.#use(ref);
      } catch (error) {
        if (stop.signal.aborted) return;
        if (this.#download === download) {
          download.problem = message(error);
          if (error instanceof CutOff)
            download.retryAt = this.#clock.now() + RETRY_AFTER;
        } else {
          this.#files.reportProblem({
            id: 'model',
            title: `${label} didn’t start`,
            detail: message(error),
          });
        }
      } finally {
        this.#changed();
      }
    };
    this.#track(work());
  }

  /** Called every minute. */
  tick() {
    const at = this.#download?.retryAt;
    if (at && this.#clock.now() >= at) this.resumeDownload();
  }

  /** True when agents were waiting for it, so there's no model now. */
  cancelDownload(): boolean {
    const only = this.#waitsForDownload() !== null;
    this.#stopDownload?.abort();
    this.#stopDownload = undefined;
    this.#download = undefined;
    this.#store.set('download', null);
    if (only)
      this.#files.updateSettings(settings => ({ ...settings, model: null }));
    this.#changed();
    return only;
  }

  signInToChatGpt(signedIn: () => Promise<unknown>) {
    if (this.#stopSignIn) throw new Error('ChatGPT is already open.');
    const stop = new AbortController();
    this.#stopSignIn = stop;
    this.#files.clearProblem('chatgpt');
    const cancel = this.#clock.after(10 * 60_000, () => {
      stop.abort();
    });
    this.#track(
      this.#source
        .signInToChatGpt(stop.signal)
        .then(signedIn)
        .catch((error: unknown) => {
          if (!stop.signal.aborted)
            this.#files.reportProblem({
              id: 'chatgpt',
              title: 'ChatGPT didn’t connect',
              detail: message(error),
            });
        })
        .finally(() => {
          cancel();
          if (this.#stopSignIn === stop) this.#stopSignIn = undefined;
          this.#changed();
        }),
    );
  }

  cancelSignIn() {
    this.#stopSignIn?.abort();
    this.#stopSignIn = undefined;
  }

  addGeminiKey = (key: string) => this.#source.addGeminiKey(key);

  async signOut(provider: 'chatgpt' | 'gemini') {
    if (this.#chosen()?.provider === provider)
      throw new Error('Your agents use it. Pick another model first.');
    await this.#source.signOut(provider);
  }

  async addModel(repo: string, manual = false) {
    const model = await this.#source.find(repo);
    this.#files.updateSettings(settings => ({
      ...settings,
      models: [...settings.models.filter(({ id }) => id !== model.id), model],
    }));
    await this.choose({ provider: 'nightwatch', id: model.id }, manual);
  }

  setServer(address: string | null) {
    const modelServer = address?.trim() ? serverAddress(address.trim()) : null;
    if (!modelServer && this.#chosen()?.provider === 'server')
      throw new Error('Your agents use it. Pick another model first.');
    this.#files.updateSettings(settings => ({ ...settings, modelServer }));
  }

  /** Back to the first question. Files already here and sign-ins stay. */
  reset() {
    this.cancelDownload();
    this.cancelSignIn();
    this.#inUse = null;
    this.#files.updateSettings(settings => ({ ...settings, model: null }));
  }

  /** A quit keeps the half-done download for next time. */
  async close() {
    this.#stopDownload?.abort();
    this.#stopSignIn?.abort();
    await this.#source.close();
  }

  #month() {
    const now = new Date(this.#clock.now());
    return `spent:${now.getFullYear()}-${String(now.getMonth() + 1)}`;
  }

  /** Notes how fast it answers and what it costs, without slowing it down. */
  #observed(ref: ModelRef, provider: Provider, label: string): Provider {
    const note = (from: number, agentId: string, reply: AssistantMessage) => {
      const { cost, input, output, cacheRead, cacheWrite } = reply.usage;
      this.#used({
        agentId,
        provider: ref.provider,
        model: label,
        input: input + cacheWrite,
        cached: cacheRead,
        output,
      });
      if (ref.provider === 'gemini' && cost.total > 0) {
        const month = this.#month();
        this.#store.set(month, this.#store.get<number>(month, 0) + cost.total);
      }
      const seconds = (this.#clock.now() - from) / 1000;
      // Short replies mostly measure reading, not writing.
      if (output >= 100 && seconds > 0)
        this.#store.set(`speed:${keyOf(ref)}`, Math.round(output / seconds));
    };
    const watch = <
      S extends AsyncIterable<{ type: string }> & {
        result(): Promise<AssistantMessage>;
      },
    >(
      stream: S,
      agentId: string,
    ): S => {
      const start = this.#clock.now();
      this.#track(
        stream.result().then(
          reply => {
            note(start, agentId, reply);
          },
          () => undefined,
        ),
      );
      return stream;
    };
    return {
      ...provider,
      stream: (...given) =>
        watch(provider.stream(...given), this.#speaker(given[1], given[2])),
      streamSimple: (model, context, options) => {
        if (ref.effort) {
          options = { ...options };
          if (ref.effort === 'off') delete options.reasoning;
          else options.reasoning = ref.effort;
        }
        const agentId = this.#speaker(context, options);
        if (
          ref.provider === 'chatgpt' &&
          this.#files.settings().cloudSearchProvider === 'model' &&
          agentId
        ) {
          const access = accessTo(
            this.#files.permissions(agentId),
            'web.search',
          );
          if (
            access === 'allow' ||
            (access === 'ask' &&
              this.#store.get(`grant:${agentId}:web.search`, 0) >
                this.#clock.now())
          ) {
            ({ context, options } = hostedSearch(
              context,
              options,
              (id, activity) => this.#recordSearch(agentId, id, activity),
            ));
          }
        }
        return watch(provider.streamSimple(model, context, options), agentId);
      },
    };
  }

  /**
   * Whose request it is. Every agent's instructions start by saying who it is.
   * Shortening a conversation goes without them, but in the same session.
   */
  #speaker(
    { messages }: Context,
    options: { sessionId?: string | undefined } | undefined,
  ): string {
    const session = options?.sessionId ?? '';
    const own = messages
      .flatMap(message =>
        message.role === 'system' ? Object.values(message.sections ?? {}) : [],
      )
      .map(section => idIn(section ?? ''))
      .findLast(Boolean);
    if (own && session) this.#speakers.set(session, own);
    return own ?? this.#speakers.get(session) ?? '';
  }
}
