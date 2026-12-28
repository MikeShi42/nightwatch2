import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as v from 'valibot';
import { ask } from './http.ts';
import { localProvider } from './local-provider.ts';
import { ModelServer } from './model-server.ts';
import { modelLabel } from './ollama.ts';
import type { Place } from './source.ts';

const ServedSchema = v.object({
  data: v.array(
    v.object({ id: v.string(), max_model_len: v.optional(v.number()) }),
  ),
});

const folders = (path: string) =>
  existsSync(path)
    ? readdirSync(path, { withFileTypes: true })
        .filter(entry => !entry.name.startsWith('.') && !entry.isFile())
        .map(entry => entry.name)
    : [];

/** Follows links, because splash links into the Hugging Face cache. */
function sizeOf(path: string): number {
  const found = statSync(path, { throwIfNoEntry: false });
  if (!found) return 0;
  if (!found.isDirectory()) return found.size;
  return readdirSync(path).reduce(
    (sum, name) => sum + sizeOf(join(path, name)),
    0,
  );
}

/** Models installed in splash. It has no app to keep open, so we start it. */
export class Splash implements Place {
  #data: string;
  #program: string | undefined;
  #models: string;
  #running: { id: string; server: ModelServer } | undefined;

  constructor(options: {
    data: string;
    program?: string | undefined;
    models?: string;
  }) {
    this.#data = options.data;
    this.#program =
      options.program ??
      [join(homedir(), '.local/bin/splash'), '/opt/homebrew/bin/splash'].find(
        path => existsSync(path),
      );
    this.#models =
      options.models ??
      join(homedir(), 'Library/Application Support/Splash/models');
  }

  #installed = () =>
    this.#program
      ? folders(this.#models).flatMap(owner =>
          folders(join(this.#models, owner)).map(name => `${owner}/${name}`),
        )
      : [];

  list = () => {
    const models = this.#installed();
    return Promise.resolve(
      models.length
        ? {
            provider: 'splash' as const,
            name: 'splash',
            note: this.#running ? 'Running' : 'Not running, starts when needed',
            cloud: false,
            signedIn: true,
            models: models.map(id => ({
              id,
              label: this.#label(id),
              note: '',
              size: sizeOf(join(this.#models, id)),
              ready: 'yes' as const,
            })),
          }
        : null,
    );
  };

  #label = (id: string) => modelLabel(id).replace(/ (MLX|GGUF).*$/, '');

  open = async (id: string) => {
    const label = this.#label(id);
    const program = this.#program;
    if (!program || !this.#installed().includes(id))
      throw new Error(`${label} is no longer in splash.`);
    if (this.#running?.id !== id) {
      await this.close();
      this.#running = {
        id,
        server: new ModelServer(
          {
            label,
            command: program,
            keyVariable: 'SPLASH_API_KEY',
            readyPath: '/ready',
            args: port => [
              ...['serve', '--model', id, '--offline', '--no-webui'],
              ...['--host', '127.0.0.1', '--port', String(port)],
              ...['--max-context', '32K', '--reasoning-effort', 'none'],
            ],
          },
          {
            pid: join(this.#data, 'splash.json'),
            log: join(this.#data, 'splash.log'),
          },
        ),
      };
    }
    const { server } = this.#running;
    const { url, key } = await server.address();
    const { data } = await ask('splash', `${url}/v1/models`, ServedSchema, {
      headers: { Authorization: `Bearer ${key}` },
    });
    return {
      id,
      label,
      provider: localProvider({
        place: 'splash',
        name: 'splash',
        id,
        label,
        contextWindow: data[0]?.max_model_len ?? 32_768,
        address: () => server.address(),
      }),
    };
  };

  async close() {
    await this.#running?.server.stop();
    this.#running = undefined;
  }
}
