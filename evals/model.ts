import type { ModelRef } from '@nightwatch/shared';

/** A bare model ID comes from Ollama. Other providers use provider/id. */
export function evalModel(given: string): ModelRef {
  if (given === 'chatgpt') return { provider: 'chatgpt', id: 'best' };
  const [, provider, id] =
    /^(nightwatch|splash|omlx|lmstudio|server|chatgpt)\/(.+)$/.exec(given) ??
    [];
  return { provider: provider ?? 'ollama', id: id ?? given } as ModelRef;
}
