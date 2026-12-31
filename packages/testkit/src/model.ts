import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import type {
  Message,
  SimpleStreamOptions,
  Model,
} from '@earendil-works/pi-ai';
import type { ModelSource } from '@nightwatch/daemon';
import type { ModelEffort, ModelGroup, ModelRef } from '@nightwatch/shared';

type Args = Parameters<typeof fauxToolCall>[1];
type Said = string | { call: string; args?: Args }[];
/** `cutOff` is a reply that ran into the length limit after saying that much. */
export type Reply = Said | { cutOff: Said };

/** What the model is told to do next. `seen` is the newest thing it was shown. */
export interface Turn {
  system: string;
  seen: string;
  tools: string[];
  /** What each tool says it does. */
  about: Record<string, string>;
  /** What each tool takes, as JSON Schema: all the model knows about it. */
  inputs: Record<string, unknown>;
  effort?: ModelEffort | undefined;
}
export type Script = (turn: Turn) => Reply | Promise<Reply>;

/** Who isn't an agent, but is asked things too. */
const others: Record<string, string> = {
  'a helper': 'You are a helper for',
  'a summary': 'You are writing a short summary',
};

/**
 * A model that follows a script per agent. An agent with nothing scripted
 * answers "OK.", so a forgotten turn can't hang a test.
 */
export class ScriptedModel implements ModelSource {
  turns: Turn[] = [];
  inspectRequest?: (
    options: SimpleStreamOptions | undefined,
    model: Model<string>,
  ) => Promise<string | undefined>;
  #scripts = new Map<string, (Reply | Script)[]>();
  #gates: { reached: () => void; open: Promise<void> }[] = [];
  #faux = fauxProvider({
    provider: 'ollama',
    models: [{ id: 'test-model', contextWindow: 32_768, input: ['text'] }],
  });

  constructor() {
    this.#arm();
  }

  /** From the next start on, the model can look at pictures. */
  seesPictures() {
    for (const model of this.#faux.models) model.input = ['text', 'image'];
  }

  /** `agent` is matched against the name in the agent's instructions. */
  script(agent: string, ...replies: (Reply | Script)[]) {
    this.#scripts.set(agent, [...(this.#scripts.get(agent) ?? []), ...replies]);
  }

  /** What a helper says. Helpers have no name of their own. */
  helper(...replies: (Reply | Script)[]) {
    this.script('a helper', ...replies);
  }

  /** Holds the next model call until `open()`, so a test can look mid-run. */
  pause() {
    const reached = Promise.withResolvers<void>();
    const open = Promise.withResolvers<void>();
    this.#gates.push({ reached: reached.resolve, open: open.promise });
    return { reached: reached.promise, open: open.resolve };
  }

  /** Everything newest that an agent was shown, turn by turn. */
  heard = (agent: string) =>
    this.turns
      .filter(({ system }) => system.includes(`You are ${agent},`))
      .map(({ seen }) => seen);

  unused() {
    return [...this.#scripts].flatMap(([agent, left]) =>
      left.length ? [`${agent}: ${left.length}`] : [],
    );
  }

  #arm() {
    this.#faux.appendResponses([
      async (context, options, _state, model) => {
        this.#arm();
        const gate = this.#gates.shift();
        if (gate) {
          gate.reached();
          // Like a real one, it stops when it is told to.
          const stopped = Promise.withResolvers<never>();
          const stop = () => {
            stopped.reject(new Error('Request was aborted'));
          };
          options?.signal?.addEventListener('abort', stop, { once: true });
          await Promise.race([gate.open, stopped.promise]);
        }
        const responseId = await this.inspectRequest?.(options, model);
        const turn = { ...describe(context), effort: options?.reasoning };
        this.turns.push(turn);
        const agent = [...this.#scripts.keys()].find(name =>
          turn.system.includes(others[name] ?? `You are ${name},`),
        );
        const next = agent ? this.#scripts.get(agent)?.shift() : undefined;
        const reply =
          typeof next === 'function' ? await next(turn) : (next ?? 'OK.');
        const cutOff = typeof reply === 'object' && 'cutOff' in reply;
        const said = cutOff ? reply.cutOff : reply;
        const calls = typeof said !== 'string';
        return fauxAssistantMessage(
          calls
            ? said.map(({ call, args }) => fauxToolCall(call, args ?? {}))
            : said,
          {
            stopReason: cutOff ? 'length' : calls ? 'toolUse' : 'stop',
            ...(responseId ? { responseId } : {}),
          },
        );
      },
    ]);
  }

  /** What a test wants to see in the list besides the scripted model. */
  others: ModelGroup[] = [];
  readonly downloads = new FakeDownloads();
  /** Set to the reason the model can't be loaded right now. */
  unavailable: string | null = null;
  /** The levels a local model turns out to have once it is loaded. */
  loadedEfforts: ModelEffort[] | undefined;
  signIn = Promise.withResolvers<void>();
  keys: string[] = [];
  signedIn = new Set<string>();
  closed = 0;

  list = () =>
    Promise.resolve({
      memory: 36,
      groups: [
        {
          provider: 'nightwatch' as const,
          name: 'Nightwatch',
          note: 'Models we download and run for you',
          cloud: false,
          signedIn: true,
          models: [
            {
              id: 'big-model',
              label: 'Big model',
              note: 'Most capable',
              size: BIG,
              ready: this.downloads.finished
                ? ('yes' as const)
                : ('download' as const),
              best: true,
            },
            {
              id: 'huge-model',
              label: 'Huge model',
              note: 'Needs 64 GB of memory',
              size: 40e9,
              ready: 'too big' as const,
            },
          ],
        },
        {
          provider: 'ollama' as const,
          name: 'Ollama',
          note: 'Running',
          cloud: false,
          signedIn: true,
          models: [
            {
              id: 'test-model',
              label: 'Test model',
              note: '',
              size: 5e9,
              ready: 'yes' as const,
            },
          ],
        },
        ...this.others,
        ...(['chatgpt', 'gemini'] as const).map(provider => ({
          provider,
          name: provider === 'chatgpt' ? 'ChatGPT' : 'Gemini',
          note: provider === 'chatgpt' ? 'Your subscription' : 'Your API key',
          cloud: true,
          signedIn: this.signedIn.has(provider),
          models: [
            {
              id: provider === 'chatgpt' ? SOL : 'gemini-helium',
              best: provider === 'chatgpt',
              efforts:
                provider === 'chatgpt'
                  ? (['low', 'high'] satisfies ModelEffort[])
                  : [],
              label: provider === 'chatgpt' ? 'GPT-6.2 Sol' : 'Gemini Helium',
              note: '',
              size: null,
              ready: 'yes' as const,
            },
          ],
        })),
      ],
    });

  open = ({ provider }: ModelRef) => {
    if (this.unavailable) return Promise.reject(new Error(this.unavailable));
    return Promise.resolve({
      provider: this.#faux.provider,
      id: 'test-model',
      label:
        provider === 'ollama'
          ? 'Test model'
          : provider === 'chatgpt'
            ? 'GPT-6.2 Sol'
            : 'Big model',
      ...(this.loadedEfforts && { efforts: this.loadedEfforts }),
    });
  };

  download: ModelSource['download'] = (_id, _settings, how) =>
    this.downloads.run(how);

  signInToChatGpt = (signal: AbortSignal) => {
    this.signIn = Promise.withResolvers<void>();
    signal.addEventListener('abort', () => {
      this.signIn.reject(new Error('The sign-in was cancelled.'));
    });
    return this.signIn.promise.then(() => void this.signedIn.add('chatgpt'));
  };

  addGeminiKey = (key: string) => {
    if (!key.startsWith('good'))
      return Promise.reject(
        new Error(
          'Google didn’t accept that key. Check it and paste it again.',
        ),
      );
    this.keys.push(key);
    this.signedIn.add('gemini');
    return Promise.resolve();
  };

  signOut = (provider: string) => {
    this.signedIn.delete(provider);
    return Promise.resolve();
  };

  find = () => Promise.reject(new Error('Hugging Face has no such model.'));
  close = () => {
    this.closed += 1;
    return Promise.resolve();
  };
}

const BIG = 16e9;
const SOL = 'gpt-6.2-sol';

/** A download that moves only when the test says so. */
class FakeDownloads {
  done = 0;
  tries = 0;
  finished = false;
  #now: PromiseWithResolvers<void> | undefined;
  #progress: ((done: number) => void) | undefined;

  run({ signal, progress }: Parameters<ModelSource['download']>[2]) {
    this.tries += 1;
    this.#now = Promise.withResolvers();
    this.#progress = progress;
    signal.addEventListener('abort', () => {
      this.#now?.reject(new Error('Stopped.'));
    });
    progress(this.done);
    return this.#now.promise;
  }

  /** Bytes there so far. */
  reach(done: number) {
    this.done = done;
    this.#progress?.(done);
  }

  finish() {
    this.reach(BIG);
    this.finished = true;
    this.#now?.resolve();
  }

  fail(error: Error) {
    this.#now?.reject(error);
  }
}

/** The prompt and tools as they stand, after every change made on the way. */
function describe({ messages }: { messages: Message[] }): Turn {
  const text = (value: unknown): string =>
    typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const sections = new Map<string, string | null>();
  const tools = new Map<string, unknown>();
  const about = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== 'system') continue;
    for (const [name, section] of Object.entries(message.sections ?? {}))
      sections.set(name, section);
    for (const { name } of message.toolsRemoved ?? []) {
      tools.delete(name);
      about.delete(name);
    }
    for (const { name, parameters, description } of message.toolsAdded ?? []) {
      tools.set(name, parameters);
      about.set(name, description);
    }
  }
  return {
    system: [...sections.values()].filter(Boolean).join('\n'),
    seen: text(messages.filter(m => m.role !== 'system').at(-1)?.content),
    tools: [...tools.keys()],
    about: Object.fromEntries(about),
    inputs: Object.fromEntries(tools),
  };
}
