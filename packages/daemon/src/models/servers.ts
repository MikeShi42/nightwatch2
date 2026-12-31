import * as v from 'valibot';
import { ask } from './http.ts';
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
      max_model_len: maybe(v.number()),
      context_length: maybe(v.number()),
      meta: maybe(v.object({ n_ctx: maybe(v.number()) })),
    }),
  ),
});

/** "mlx-community--Qwen3.8-27B-4bit" reads as "Qwen3.8 27B 4bit". */
const plainLabel = (id: string) => modelLabel(id.split('--').at(-1) ?? id);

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
