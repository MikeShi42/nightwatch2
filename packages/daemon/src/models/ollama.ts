import * as v from 'valibot';
import { ask, postJson } from './http.ts';
import { localProvider } from './local-provider.ts';
import { modelConnection, type ServerLaunch } from './server-launch.ts';
import type { Place } from './source.ts';

const TagsSchema = v.object({
  models: v.array(
    v.object({
      name: v.string(),
      size: v.number(),
      remote_host: v.optional(v.string()),
      remote_model: v.optional(v.string()),
      details: v.optional(v.object({ format: v.optional(v.string()) })),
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
export function ollama(
  url = 'http://127.0.0.1:11434',
  launcher?: ServerLaunch,
): Place {
  const installed = async () =>
    (await ask('Ollama', `${url}/api/tags`, TagsSchema)).models.filter(
      model =>
        !model.remote_host &&
        !model.remote_model &&
        ['gguf', 'safetensors'].includes(model.details?.format ?? '') &&
        model.capabilities.includes('tools'),
    );
  const connection = modelConnection(url, installed, launcher);
  return {
    start: connection.start,
    async list() {
      const { models, canStart } = await connection.list();
      if (!models?.length && !canStart) return null;
      return {
        provider: 'ollama',
        name: 'Ollama',
        note: canStart ? 'Not running' : 'Running',
        cloud: false,
        signedIn: true,
        canStart,
        models: (models ?? [])
          .sort((a, b) => b.size - a.size)
          .map(({ name, size }) => ({
            id: name,
            label: modelLabel(name),
            note: '',
            size,
            ready: 'yes',
          })),
      };
    },
    async open(id, startup) {
      const label = modelLabel(id);
      const isModel = ({ name }: { name: string }) => name === id;
      const missing = `${label} is no longer in Ollama.`;
      if (!(await connection.open(startup)).some(isModel))
        throw new Error(missing);
      await ask(
        'Ollama',
        `${url}/api/generate`,
        v.unknown(),
        postJson({ model: id, prompt: '', stream: false }, 180_000),
      );
      const loaded = (
        await ask('Ollama', `${url}/api/ps`, LoadedSchema)
      ).models.find(({ name }) => name === id);
      return {
        id,
        label,
        provider: localProvider({
          place: 'ollama',
          name: 'Ollama',
          id,
          label,
          contextWindow: loaded?.context_length ?? 4096,
          address: connection.address(startup, isModel, missing),
          params: { think: false, reasoning_effort: 'none' },
        }),
      };
    },
  };
}
