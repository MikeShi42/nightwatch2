import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as v from 'valibot';
import { ask, postJson } from './http.ts';
import { localProvider } from './local-provider.ts';
import { modelLabel } from './ollama.ts';
import { modelConnection, type ServerLaunch } from './server-launch.ts';
import type { Place } from './source.ts';

const maybe = <T extends v.GenericSchema>(schema: T) =>
  v.optional(v.nullable(schema), null);
const ModelsSchema = v.object({
  data: v.array(
    v.object({
      id: v.string(),
      owned_by: maybe(v.string()),
      model_type: maybe(v.string()),
      max_model_len: maybe(v.number()),
      context_length: maybe(v.number()),
      meta: maybe(v.object({ n_ctx: maybe(v.number()) })),
    }),
  ),
});
const LmStudioSchema = v.object({
  data: v.array(
    v.object({
      id: v.string(),
      type: v.string(),
      loaded_context_length: maybe(v.number()),
      capabilities: maybe(v.array(v.string())),
    }),
  ),
});

/** "mlx-community--Qwen3.8-27B-4bit" reads as "Qwen3.8 27B 4bit". */
const plainLabel = (id: string) => modelLabel(id.split('--').at(-1) ?? id);

/** oMLX listens on 8000 unless its settings say otherwise. */
export function omlxAddress(settings = join(homedir(), '.omlx/settings.json')) {
  const PortSchema = v.object({
    server: v.object({ port: v.pipe(v.number(), v.integer()) }),
  });
  try {
    const { server } = v.parse(
      PortSchema,
      JSON.parse(readFileSync(settings, 'utf8')),
    );
    return `http://127.0.0.1:${server.port}`;
  } catch {
    return 'http://127.0.0.1:8000';
  }
}

export function omlx(url = omlxAddress(), launcher?: ServerLaunch): Place {
  const installed = async () =>
    (await ask('oMLX', `${url}/v1/models`, ModelsSchema)).data.filter(
      model =>
        // Another program may be listening on the same port.
        model.owned_by === 'omlx' &&
        ['llm', 'vlm', null].includes(model.model_type),
    );
  const connection = modelConnection(url, installed, launcher);
  return {
    start: connection.start,
    async list() {
      const { models, canStart } = await connection.list();
      if (!models?.length && !canStart) return null;
      return {
        provider: 'omlx',
        name: 'oMLX',
        note: canStart ? 'Not running' : 'Running',
        cloud: false,
        signedIn: true,
        canStart,
        models: (models ?? []).map(({ id }) => ({
          id,
          label: plainLabel(id),
          note: '',
          size: null,
          ready: 'yes',
        })),
      };
    },
    async open(id, startup) {
      const label = plainLabel(id);
      const isModel = (model: { id: string }) => model.id === id;
      const missing = `${label} is no longer in oMLX.`;
      const found = (await connection.open(startup)).find(isModel);
      if (!found) throw new Error(missing);
      return {
        id,
        label,
        provider: localProvider({
          place: 'omlx',
          name: 'oMLX',
          id,
          label,
          contextWindow: found.max_model_len ?? 32_768,
          address: connection.address(startup, isModel, missing),
          params: { chat_template_kwargs: { enable_thinking: false } },
        }),
      };
    },
  };
}

export function lmStudio(
  url = 'http://127.0.0.1:1234',
  launcher?: ServerLaunch,
): Place {
  const installed = async () =>
    (
      await ask('LM Studio', `${url}/api/v0/models`, LmStudioSchema)
    ).data.filter(
      ({ type, capabilities }) =>
        ['llm', 'vlm'].includes(type) && capabilities?.includes('tool_use'),
    );
  const connection = modelConnection(url, installed, launcher);
  return {
    start: connection.start,
    async list() {
      const { models, canStart } = await connection.list();
      if (!models?.length && !canStart) return null;
      return {
        provider: 'lmstudio',
        name: 'LM Studio',
        note: canStart ? 'Not running' : 'Running',
        cloud: false,
        signedIn: true,
        canStart,
        models: (models ?? []).map(({ id }) => ({
          id,
          label: plainLabel(id),
          note: '',
          size: null,
          ready: 'yes',
        })),
      };
    },
    async open(id, startup) {
      const label = plainLabel(id);
      const isModel = (model: { id: string }) => model.id === id;
      const missing = `${label} is no longer in LM Studio.`;
      if (!(await connection.open(startup)).some(isModel))
        throw new Error(missing);
      // It loads a model at the first request, and only then says how much fits.
      await ask(
        'LM Studio',
        `${url}/v1/chat/completions`,
        v.unknown(),
        postJson(
          {
            model: id,
            messages: [{ role: 'user', content: 'Hi' }],
            max_tokens: 1,
          },
          180_000,
        ),
      );
      const loaded = (await installed()).find(isModel);
      return {
        id,
        label,
        provider: localProvider({
          place: 'lmstudio',
          name: 'LM Studio',
          id,
          label,
          contextWindow: loaded?.loaded_context_length ?? 4096,
          address: connection.address(startup, isModel, missing),
        }),
      };
    },
  };
}

/** A server the user added by address. Only a plain web address will do. */
export function serverAddress(address: string): string {
  let url: URL;
  try {
    url = new URL(address.includes('://') ? address : `http://${address}`);
  } catch {
    throw new Error('Enter an address, such as http://127.0.0.1:8080.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username)
    throw new Error('Enter an address, such as http://127.0.0.1:8080.');
  return (url.origin + url.pathname).replace(/\/(v1\/?)?$/, '');
}

export const thisMac = (address: string) =>
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(address).hostname);

export function otherServer(url: string, launcher?: ServerLaunch): Place {
  const { host } = new URL(url);
  const local = thisMac(url);
  const installed = async () =>
    (await ask(host, `${url}/v1/models`, ModelsSchema)).data;
  const connection = modelConnection(
    url,
    installed,
    local ? launcher : undefined,
  );
  return {
    start: connection.start,
    async list() {
      const { models, canStart } = await connection.list();
      return {
        provider: 'server',
        name: host,
        note: !models
          ? 'Not answering'
          : local
            ? 'Running'
            : 'What agents read is sent there',
        cloud: !local,
        signedIn: true,
        canStart,
        models: (models ?? []).map(({ id }) => ({
          id,
          label: plainLabel(id),
          note: '',
          size: null,
          ready: 'yes',
        })),
      };
    },
    async open(id, startup) {
      const label = plainLabel(id);
      const isModel = (model: { id: string }) => model.id === id;
      const missing = `${host} no longer has ${label}.`;
      const found = (await connection.open(startup)).find(isModel);
      if (!found) throw new Error(missing);
      return {
        id,
        label,
        provider: localProvider({
          place: 'server',
          name: host,
          id,
          label,
          contextWindow:
            found.max_model_len ??
            found.context_length ??
            found.meta?.n_ctx ??
            32_768,
          address: connection.address(startup, isModel, missing),
        }),
      };
    },
  };
}
