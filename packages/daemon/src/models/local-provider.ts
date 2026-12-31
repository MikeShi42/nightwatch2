import {
  createProvider,
  type Model,
  type Provider,
  type StreamOptions,
  type TranscriptContext,
} from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import type { ModelEffort, ModelPlace } from '@nightwatch/shared';

/** Less than this and an agent's own instructions and tools barely fit. */
const ENOUGH_CONTEXT = 8192;

/** A server on this Mac that speaks OpenAI's API, as Pi wants it. */
export function localProvider(options: {
  place: ModelPlace;
  /** What the user knows the server as. */
  name: string;
  id: string;
  label: string;
  /** What is really loaded. Most servers silently drop text beyond this. */
  contextWindow: number;
  /** Asked before every request, so a server that stopped is started again. */
  address: () => Promise<{ url: string; key: string }>;
  /** Without one, the server decides how much the model thinks. */
  effort?: ModelEffort | undefined;
}): Provider {
  const { place, name, id, label, contextWindow, effort } = options;
  if (contextWindow < ENOUGH_CONTEXT)
    throw new Error(
      `${label} has room for only ${contextWindow.toLocaleString('en-US')} tokens, and agents need at least ${ENOUGH_CONTEXT.toLocaleString('en-US')}. Raise its context length in ${name}, then try again.`,
    );
  const api = openAICompletionsApi();
  const steady = <T extends StreamOptions>(given: T | undefined) =>
    ({ ...given, temperature: 0 }) as T;
  return createProvider({
    id: place,
    auth: {
      apiKey: {
        name: `${name} on this Mac`,
        async resolve() {
          const { url, key } = await options.address();
          return { auth: { apiKey: key, baseUrl: `${url}/v1` } };
        },
      },
    },
    models: [
      {
        id,
        name: label,
        api: 'openai-completions',
        provider: place,
        baseUrl: 'http://127.0.0.1/v1',
        reasoning: false,
        input: ['text'],
        contextWindow,
        // No limit of our own. Pi lowers this to the room the input leaves.
        maxTokens: contextWindow,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        ...(effort && {
          samplingParams: {
            reasoning_effort: effort === 'off' ? 'none' : effort,
          },
        }),
        compat: { supportsDeveloperRole: false, supportsStore: false },
      },
    ],
    api: {
      stream: (
        model: Model<'openai-completions'>,
        context: TranscriptContext,
        given,
      ) => api.stream(model, context, steady(given)),
      streamSimple: (
        model: Model<'openai-completions'>,
        context: TranscriptContext,
        given,
      ) => api.streamSimple(model, context, steady(given)),
    },
  });
}
