import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as v from 'valibot';
import { ask } from './http.ts';
import { localProvider } from './local-provider.ts';
import { ModelServer } from './model-server.ts';
import { modelLabel } from './ollama.ts';
import { findProgram } from './server-launch.ts';
import type { ModelStartup, Place } from './source.ts';

const exec = promisify(execFile);

const ServedSchema = v.object({
  data: v.array(
    v.object({
      id: v.string(),
      owned_by: v.optional(v.string()),
      max_model_len: v.optional(v.number()),
    }),
  ),
});

async function externalSplash(id?: string) {
  const port = Number(process.env.SPLASH_PORT ?? 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return;
  const url = `http://127.0.0.1:${port}`;
  const served = await ask('Splash', `${url}/v1/models`, ServedSchema, {
    signal: AbortSignal.timeout(id === undefined ? 1000 : 5000),
  }).catch(() => null);
  const model = served?.data.find(
    model =>
      model.owned_by === 'splash' && (id === undefined || model.id === id),
  );
  if (model) return { url, key: 'local', model };
}

/** Splash 1.9.3 lists the model ID, decimal GB and installed commit(s). */
function installedModels(output: string) {
  return output.split('\n').flatMap(line => {
    const [, id, gb, missing] =
      /^(\S+\/\S+)\s+(\d+(?:\.\d+)?) GB\s+[a-f0-9]{12}(?:, [a-f0-9]{12})*( files missing)?$/.exec(
        line.trim(),
      ) ?? [];
    if (!id || !gb || missing) return [];
    return [{ id, size: Math.round(Number(gb) * 1e9) }];
  });
}

/** Use an existing Splash model when possible. Only manage our own fallback. */
export class Splash implements Place {
  #data: string;
  #program: string | undefined;
  #listing?: Promise<ReturnType<typeof installedModels>>;
  #running: { id: string; server: ModelServer } | undefined;

  constructor(options: { data: string; program?: string | undefined }) {
    this.#data = options.data;
    this.#program = options.program;
  }

  #command = () => this.#program ?? findProgram('splash');

  #installed(program: string) {
    return (this.#listing ??= exec(program, ['list'], { timeout: 10_000 })
      .then(({ stdout }) => installedModels(stdout))
      .finally(() => {
        this.#listing = undefined;
      }));
  }

  list = async () => {
    const program = this.#command();
    if (!program) return null;
    const models = await this.#installed(program).catch(() => null);
    if (models?.length === 0) return null;
    return {
      provider: 'splash' as const,
      name: 'Splash',
      note: models
        ? this.#running?.server.running || (await externalSplash())
          ? 'Running'
          : 'Not running'
        : 'Couldn’t list models. Splash 1.9.3 or later is required.',
      cloud: false,
      signedIn: true,
      models: (models ?? []).map(({ id, size }) => ({
        id,
        label: this.#label(id),
        note: '',
        size,
        ready: 'yes' as const,
      })),
    };
  };

  #label = (id: string) => {
    const [repo = id, variant] = id.split(':');
    const name = modelLabel(repo).replace(/ (MLX|GGUF).*$/, '');
    return variant ? `${name} (${variant})` : name;
  };

  open = async (id: string, startup?: ModelStartup) => {
    const label = this.#label(id);
    const program = this.#command();
    if (
      !program ||
      !(await this.#installed(program)).some(model => model.id === id)
    )
      throw new Error(`${label} is no longer in Splash.`);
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
    const address = async (manual = false) => {
      // Verify the model again before each request. A different server or
      // model can take over the same port between agent runs.
      if (!server.running) {
        const external = await externalSplash(id);
        if (this.#running?.server !== server)
          throw new Error('The model was switched off.');
        if (external) return external;
      }
      const managed = await server.address(manual || startup?.automatic());
      return { ...managed, model: undefined };
    };
    const target = await address(startup?.manual);
    const model =
      target.model ??
      (
        await ask('Splash', `${target.url}/v1/models`, ServedSchema, {
          headers: { Authorization: `Bearer ${target.key}` },
        })
      ).data[0];
    return {
      id,
      label,
      provider: localProvider({
        place: 'splash',
        name: 'Splash',
        id,
        label,
        // A later request may need the private server's 32K context.
        contextWindow: Math.min(model?.max_model_len ?? 32_768, 32_768),
        address,
      }),
    };
  };

  async close() {
    await this.#running?.server.stop();
    this.#running = undefined;
  }
}
