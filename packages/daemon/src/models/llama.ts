import type { ModelChoice, ModelFile } from '@nightwatch/shared';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as v from 'valibot';
import { download } from './download.ts';
import { ask } from './http.ts';
import { localProvider } from './local-provider.ts';
import { ModelServer } from './model-server.ts';
import type { ModelSettings, OpenModel, Place } from './source.ts';

interface Suggested extends ModelFile {
  note: string;
  /** GB of memory it runs well in. */
  needs: number;
  args?: string[];
}

/** One per size of Mac, best first. Sizes and checksums are the publisher's. */
const suggested: Suggested[] = [
  {
    id: 'qwen3.8-27b',
    label: 'Qwen3.8 27B',
    note: 'Most capable',
    needs: 32,
    repo: 'unsloth/Qwen3.8-27B-GGUF',
    revision: '4af51b3542f775b0a8e4b310bfb3f17e01c306c9',
    file: 'Qwen3.8-27B-UD-Q4_K_M.gguf',
    size: 16_564_259_744,
    sha256: '1bce504dfecd84153666928a41d8a66706f0158d3a317bc5196b72819d7dc529',
  },
  {
    id: 'gpt-oss-20b',
    label: 'gpt-oss 20B',
    note: 'Good at multi-step work',
    needs: 24,
    repo: 'unsloth/gpt-oss-20b-GGUF',
    revision: 'd449b42d93e1c2c7bda5312f5c25c8fb91dfa9b4',
    file: 'gpt-oss-20b-Q4_K_M.gguf',
    size: 11_624_759_488,
    sha256: 'c27536640e410032865dc68781d80a08b98f8db5e93575919af8ccc0568aeb4f',
    // It always thinks first. This keeps it short.
    args: ['--reasoning-effort', 'low'],
  },
  {
    id: 'gemma-4-12b',
    label: 'Gemma 4 12B',
    note: 'Good at reading and writing',
    needs: 16,
    repo: 'unsloth/gemma-4-12b-it-GGUF',
    revision: 'fc034cfff751157913579611efad8462ac1be606',
    file: 'gemma-4-12b-it-Q4_K_M.gguf',
    size: 7_121_861_440,
    sha256: '0a270ec9fe6b34f4a0d33992b6135117b484ebc4766ab76b51d4ae8c457e4c42',
  },
  {
    id: 'qwen3.5-9b',
    label: 'Qwen3.5 9B',
    note: 'Quickest, for simple jobs',
    needs: 16,
    repo: 'unsloth/Qwen3.5-9B-GGUF',
    revision: '3885219b6810b007914f3a7950a8d1b469d598a5',
    file: 'Qwen3.5-9B-Q4_K_M.gguf',
    size: 5_680_522_464,
    sha256: '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8',
  },
];

const bestFor = (memory: number) =>
  memory >= 32 ? 'qwen3.8-27b' : memory >= 24 ? 'gpt-oss-20b' : 'qwen3.5-9b';

const PropsSchema = v.object({
  default_generation_settings: v.object({ n_ctx: v.number() }),
});
const RepoSchema = v.object({
  sha: v.string(),
  siblings: v.array(
    v.object({
      rfilename: v.string(),
      size: v.optional(v.number(), 0),
      lfs: v.optional(v.object({ sha256: v.string() })),
    }),
  ),
});

export interface LlamaOptions {
  /** Where model files and the server's own notes go. */
  data: string;
  /** The bundled llama-server. */
  program: string;
  /** GB. */
  memory: number;
  /** Hugging Face, or a stand-in for it. */
  hub?: string;
}

/** Models Nightwatch downloads and runs itself, with llama.cpp. */
export class Llama {
  #options: LlamaOptions;
  #hub: string;
  #running: { id: string; server: ModelServer } | undefined;

  constructor(options: LlamaOptions) {
    this.#options = options;
    this.#hub = options.hub ?? 'https://huggingface.co';
  }

  #path = (model: ModelFile) =>
    join(
      this.#options.data,
      'models',
      `${model.sha256.slice(0, 8)}-${model.file}`,
    );

  #all = (settings: ModelSettings): (ModelFile & Partial<Suggested>)[] => [
    ...suggested,
    ...settings.models,
  ];

  #find(id: string, settings: ModelSettings) {
    const model = this.#all(settings).find(each => each.id === id);
    if (!model) throw new Error('Nightwatch doesn’t know that model.');
    return model;
  }

  place(settings: ModelSettings): Place {
    const { memory } = this.#options;
    return {
      list: () =>
        Promise.resolve({
          provider: 'nightwatch',
          name: 'Nightwatch',
          note: 'Models we download and run for you',
          cloud: false,
          signedIn: true,
          models: this.#all(settings).map((model): ModelChoice => {
            // A model somebody added: its file, plus room to work in.
            const needs = model.needs ?? Math.ceil(model.size / 1e9 / 0.65);
            const fits = needs <= memory;
            return {
              id: model.id,
              label: model.label,
              note: fits
                ? (model.note ?? 'Added by you')
                : `Needs ${needs} GB of memory`,
              size: model.size,
              ready: !fits
                ? 'too big'
                : existsSync(this.#path(model))
                  ? 'yes'
                  : 'download',
              best: model.id === bestFor(memory),
            };
          }),
        }),
      open: id => this.#open(id, settings),
    };
  }

  async download(
    id: string,
    settings: ModelSettings,
    options: { signal: AbortSignal; progress: (done: number) => void },
  ) {
    const model = this.#find(id, settings);
    const { repo, revision, file, size, sha256 } = model;
    await download({
      url: `${this.#hub}/${repo}/resolve/${revision}/${file}`,
      path: this.#path(model),
      size,
      sha256,
      ...options,
    });
  }

  async #open(id: string, settings: ModelSettings): Promise<OpenModel> {
    const model = this.#find(id, settings);
    const path = this.#path(model);
    const { label } = model;
    if (!existsSync(path)) throw new Error(`${label} isn’t downloaded yet.`);
    if (this.#running?.id !== id) {
      await this.close();
      const { data, program } = this.#options;
      this.#running = {
        id,
        server: new ModelServer(
          {
            label,
            command: program,
            keyVariable: 'LLAMA_API_KEY',
            readyPath: '/health',
            args: port => [
              ...['--model', path, '--alias', id],
              ...['--host', '127.0.0.1', '--port', String(port)],
              // One agent thinks at a time, so all the room goes to it.
              ...['--ctx-size', '32768', '--parallel', '1'],
              // Hands the memory back after ten quiet minutes.
              ...['--sleep-idle-seconds', '600'],
              ...['--offline', '--no-ui'],
              ...(model.args ?? ['--reasoning', 'off']),
            ],
          },
          {
            pid: join(data, 'llama.json'),
            log: join(data, 'llama.log'),
          },
        ),
      };
    }
    const { server } = this.#running;
    const { url, key } = await server.address();
    const props = await ask(label, `${url}/props`, PropsSchema, {
      headers: { Authorization: `Bearer ${key}` },
    });
    return {
      id,
      label,
      provider: localProvider({
        place: 'nightwatch',
        name: 'Nightwatch',
        id,
        label,
        contextWindow: props.default_generation_settings.n_ctx,
        address: () => server.address(),
      }),
    };
  }

  /** Looks a model up by name and picks the file that suits a Mac. */
  async find(repo: string): Promise<ModelFile> {
    const name = repo
      .trim()
      .replace(/^https:\/\/huggingface\.co\//, '')
      .replace(/\/$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(name))
      throw new Error(
        'Enter its Hugging Face name, such as unsloth/Qwen3.5-9B-GGUF.',
      );
    const response = await fetch(`${this.#hub}/api/models/${name}?blobs=true`, {
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw new Error('Hugging Face can’t be reached right now.');
    });
    // It answers 401 for names that don't exist.
    if (!response.ok)
      throw new Error(`Hugging Face has no model called ${name}.`);
    const { sha, siblings } = v.parse(RepoSchema, await response.json());
    const files = siblings.filter(
      ({ rfilename, lfs }) =>
        lfs &&
        /^[\w.-]+\.gguf$/.test(rfilename) &&
        !/mmproj|mtp|-of-\d/i.test(rfilename),
    );
    const pick = ['Q4_K_M', 'Q4_K_S', 'Q4_0', 'Q5_K_M', 'Q8_0']
      .map(kind => files.find(({ rfilename }) => rfilename.includes(kind)))
      .find(Boolean);
    if (!pick?.lfs)
      throw new Error(
        `${name} has no single GGUF file Nightwatch can run. Try one ending in -GGUF.`,
      );
    return {
      id: name,
      label: (name.split('/')[1] ?? name)
        .replace(/-GGUF$/i, '')
        .replaceAll('-', ' '),
      repo: name,
      revision: sha,
      file: pick.rfilename,
      size: pick.size,
      sha256: pick.lfs.sha256,
    };
  }

  async close() {
    await this.#running?.server.stop();
    this.#running = undefined;
  }
}

/** The llama.cpp that ships with the app: beside the bundle, or in the repo. */
export function llamaProgram(): string {
  const places = [
    './llama/llama-server',
    '../../../../vendor/llama/llama-server',
  ];
  const paths = places.map(place =>
    fileURLToPath(new URL(place, import.meta.url)),
  );
  return paths.find(path => existsSync(path)) ?? 'llama-server';
}
