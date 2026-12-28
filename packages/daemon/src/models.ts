import {
  createProvider,
  type TranscriptContext,
  type Model,
  type Provider,
  type StreamOptions,
} from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import type { LocalModel } from '@nightwatch/shared';
import * as v from 'valibot';

export interface ModelSource {
  /** Models on this Mac that can use tools. */
  list(): Promise<LocalModel[]>;
  /** Loads a model and returns the provider that serves it, with id "ollama". */
  open(id: string): Promise<Provider>;
}

const TagsSchema = v.object({
  models: v.array(
    v.object({
      name: v.string(),
      size: v.number(),
      remote_host: v.optional(v.string()),
      remote_model: v.optional(v.string()),
      details: v.optional(
        v.object({
          format: v.optional(v.string()),
          parameter_size: v.optional(v.string()),
        }),
      ),
      capabilities: v.optional(v.array(v.string()), []),
    }),
  ),
});
const LoadedSchema = v.object({
  models: v.array(
    v.object({ name: v.string(), context_length: v.optional(v.number()) }),
  ),
});

/** "qwen3.8:27b-mlx" reads as "Qwen3.8 27B". */
export function modelLabel(id: string): string {
  const [name = id, tag = ''] = id.split('/').at(-1)?.split(':') ?? [];
  const size = /\d+(\.\d+)?b/i.exec(tag)?.[0].toUpperCase();
  const title = name
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  const effective = /^(e\d+b)/i.exec(tag)?.[1]?.toUpperCase();
  return [title, effective ?? size].filter(Boolean).join(' ');
}

/** Models in Ollama on this Mac. Cloud models it lists are left out. */
export function ollama(url = 'http://127.0.0.1:11434'): ModelSource {
  const ask = async <T extends v.GenericSchema>(
    path: string,
    schema: T,
    init?: RequestInit,
  ): Promise<v.InferOutput<T>> => {
    const response = await fetch(`${url}${path}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      ...init,
    }).catch((error: unknown) => {
      // It loads one model at a time when memory is short.
      throw new Error(
        error instanceof Error && error.name === 'TimeoutError'
          ? 'Ollama is busy, perhaps with another program. Nightwatch will try again.'
          : 'Ollama isn’t running. Open it, then try again.',
      );
    });
    if (!response.ok)
      throw new Error(`Ollama answered with an error (${response.status}).`);
    return v.parse(schema, await response.json());
  };
  const installed = async () =>
    (await ask('/api/tags', TagsSchema)).models.filter(
      model =>
        !model.remote_host &&
        !model.remote_model &&
        ['gguf', 'safetensors'].includes(model.details?.format ?? '') &&
        model.capabilities.includes('tools'),
    );
  return {
    async list() {
      try {
        return (await installed())
          .sort((a, b) => b.size - a.size)
          .map(({ name, size }) => ({
            provider: 'ollama' as const,
            id: name,
            label: modelLabel(name),
            size,
          }));
      } catch {
        // Not installed or not running, so there is nothing to offer.
        return [];
      }
    },
    async open(id) {
      const found = (await installed()).find(({ name }) => name === id);
      if (!found) throw new Error(`${modelLabel(id)} is no longer in Ollama.`);
      await ask('/api/generate', v.unknown(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: id, prompt: '', stream: false }),
        signal: AbortSignal.timeout(180_000),
      });
      const loaded = (await ask('/api/ps', LoadedSchema)).models.find(
        ({ name }) => name === id,
      );
      const api = openAICompletionsApi();
      const steady = <T extends StreamOptions>(options: T | undefined) =>
        ({ ...options, temperature: 0 }) as T;
      return createProvider({
        id: 'ollama',
        auth: {
          apiKey: {
            name: 'Ollama on this Mac',
            resolve: () => Promise.resolve({ auth: { apiKey: 'local' } }),
          },
        },
        models: [
          {
            id,
            name: modelLabel(id),
            api: 'openai-completions',
            provider: 'ollama',
            baseUrl: `${url}/v1`,
            reasoning: false,
            input: ['text'],
            // What is really loaded. Ollama silently drops text beyond this.
            contextWindow: loaded?.context_length ?? 4096,
            maxTokens: 4096,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            samplingParams: { think: false, reasoning_effort: 'none' },
            compat: { supportsDeveloperRole: false, supportsStore: false },
          },
        ],
        api: {
          stream: (
            model: Model<'openai-completions'>,
            context: TranscriptContext,
            options,
          ) => api.stream(model, context, steady(options)),
          streamSimple: (
            model: Model<'openai-completions'>,
            context: TranscriptContext,
            options,
          ) => api.streamSimple(model, context, steady(options)),
        },
      });
    },
  };
}
