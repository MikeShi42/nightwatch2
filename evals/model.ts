import type { ModelRef } from '@nightwatch/shared';

/** Without an id, the provider's recommended model. */
export type EvalModel = Omit<ModelRef, 'id'> & { id?: string };

/** A bare model ID comes from Ollama. Other providers use provider/id. */
export function evalModel(given: string): EvalModel {
  if (given === 'chatgpt') return { provider: 'chatgpt' };
  const [, provider, id] =
    /^(nightwatch|splash|omlx|lmstudio|server|chatgpt)\/(.+)$/.exec(given) ??
    [];
  return { provider: provider ?? 'ollama', id: id ?? given } as EvalModel;
}
