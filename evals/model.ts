import type { ModelRef } from '@nightwatch/shared';

/** A bare model ID comes from Ollama. Other local providers use provider/id. */
export function evalModel(given: string): ModelRef {
  const [, provider, id] =
    /^(nightwatch|splash|omlx|lmstudio|server)\/(.+)$/.exec(given) ?? [];
  return { provider: provider ?? 'ollama', id: id ?? given } as ModelRef;
}
