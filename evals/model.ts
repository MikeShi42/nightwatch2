import type { ModelRef } from '@nightwatch/shared';

/**
 * A bare model ID comes from Ollama. Other providers use provider/id. Always an
 * exact model: scores from a moving name can't be compared.
 */
export function evalModel(given: string): ModelRef {
  if (given === 'chatgpt')
    throw new Error('Name the ChatGPT model, such as chatgpt/gpt-6.2-sol.');
  const [, provider, id] =
    /^(nightwatch|splash|omlx|lmstudio|server|chatgpt)\/(.+)$/.exec(given) ??
    [];
  return { provider: provider ?? 'ollama', id: id ?? given } as ModelRef;
}
