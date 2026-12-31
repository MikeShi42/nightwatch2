import { createModels } from '@earendil-works/pi-ai';
import {
  requiresToolCallId,
  usesGoogleThinkingLevel,
} from '@earendil-works/pi-ai/api/google-shared';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import {
  CloudModels,
  download,
  Llama,
  modelLabel,
  ollama,
  otherServer,
  realModels,
  serverAddress,
  Splash,
  type Secrets,
} from '@nightwatch/daemon';
import type { ModelEffort, ModelFile } from '@nightwatch/shared';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { localProvider } from '../src/models/local-provider.ts';
import { ServerLaunch } from '../src/models/server-launch.ts';

async function serve(listener: RequestListener) {
  const server = createServer(listener);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const stop = async () => {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  };
  onTestFinished(stop);
  return { url: `http://127.0.0.1:${port}`, stop };
}
const answer =
  (pages: Record<string, unknown>): RequestListener =>
  (request, response) => {
    const page = pages[request.url ?? ''];
    response.statusCode = page === undefined ? 404 : 200;
    response.end(JSON.stringify(page ?? {}));
  };
function folder() {
  const path = mkdtempSync(join(tmpdir(), 'nw-models-'));
  onTestFinished(() => {
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}
const none = { models: [], modelServer: null };

test('only models that run here and can use tools are offered', async () => {
  const model = (name: string, more = {}) => ({
    name,
    size: 5e9,
    details: { format: 'gguf' },
    capabilities: ['completion', 'tools'],
    ...more,
  });
  const { url, stop } = await serve(
    answer({
      '/api/tags': {
        models: [
          model('small:4b'),
          model('big:27b-mlx', { size: 17e9 }),
          model('cloud:latest', { remote_host: 'https://ollama.com' }),
          model('embed:latest', { capabilities: ['embedding'] }),
        ],
      },
    }),
  );
  const found = await ollama(url).list();
  expect(found?.models.map(({ label }) => label)).toEqual([
    'Big 27B',
    'Small 4B',
  ]);
  await stop();

  const gone = ollama(url);
  expect(await gone.list()).toBeNull();
  await expect(gone.open('small:4b')).rejects.toThrow('Ollama isn’t running');
});

test.each([
  {
    name: 'its own levels',
    capabilities: ['completion', 'tools', 'thinking'],
    thinking: { values: [false, 'low', 'medium', 'max'], default: 'medium' },
    efforts: ['off', 'low', 'medium', 'max'],
  },
  {
    name: 'levels but no way to turn it off',
    capabilities: ['completion', 'tools', 'thinking'],
    thinking: { values: ['low', 'medium', 'high'], default: 'medium' },
    efforts: ['low', 'medium', 'high'],
  },
  {
    name: 'only on and off',
    capabilities: ['completion', 'tools', 'thinking'],
    thinking: { values: [false, true], default: true },
    efforts: ['off'],
  },
  {
    name: 'no details',
    capabilities: ['completion', 'tools', 'thinking'],
    efforts: ['off'],
  },
  {
    name: 'no thinking',
    capabilities: ['completion', 'tools'],
    thinking: { values: [false], default: false },
    efforts: [],
  },
])(
  'an Ollama model with $name offers $efforts',
  async ({ efforts, ...shown }) => {
    const { url } = await serve(
      answer({
        '/api/tags': {
          models: [
            {
              name: 'small:4b',
              size: 5e9,
              details: { format: 'gguf' },
              capabilities: shown.capabilities,
            },
          ],
        },
        '/api/show': shown,
        '/api/generate': {},
        '/api/ps': { models: [{ name: 'small:4b', context_length: 32_768 }] },
      }),
    );
    const params = async (effort?: ModelEffort) =>
      (
        await ollama(url).open('small:4b', undefined, effort)
      ).provider.getModels()[0]?.samplingParams;
    expect((await ollama(url).open('small:4b')).efforts).toEqual(efforts);
    // Without a choice, Ollama decides.
    expect(await params()).toBeUndefined();
    expect(await params('off')).toEqual({ reasoning_effort: 'none' });
    expect(await params('max')).toEqual({ reasoning_effort: 'max' });
  },
);

test.each([
  ['qwen3.8:27b-mlx', 'Qwen3.8 27B'],
  ['gemma4:e4b', 'Gemma4 E4B'],
  ['nanbeige/Nanbeige4.3-3B:q4_k_m', 'Nanbeige4.3 3B'],
])('%s reads as %s', (id, label) => {
  expect(modelLabel(id)).toBe(label);
});

test('a model with too little room says so before any agent uses it', async () => {
  const { url } = await serve(
    answer({ '/v1/models': { data: [{ id: 'small', max_model_len: 4096 }] } }),
  );
  await expect(otherServer(url).open('small')).rejects.toThrow(
    `Raise its context length in ${new URL(url).host}`,
  );
});

test('a local reply may use all the room left in the context', async () => {
  let asked: { max_completion_tokens?: number } = {};
  const { url } = await serve((request, response) => {
    let body = '';
    request.on('data', chunk => (body += String(chunk)));
    request.on('end', () => {
      asked = JSON.parse(body) as typeof asked;
      response.setHeader('content-type', 'text/event-stream');
      response.end(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  const provider = localProvider({
    place: 'splash',
    name: 'Splash',
    id: 'model',
    label: 'Model',
    contextWindow: 32_768,
    address: () => Promise.resolve({ url, key: 'local' }),
  });
  const models = createModels();
  models.setProvider(provider);
  const model = models.getModel('splash', 'model');
  if (!model) throw new Error('No model.');
  const reply = await models
    .streamSimple(model, {
      messages: [{ role: 'user', content: 'Hello', timestamp: 0 }],
    })
    .result();
  expect(reply.stopReason).toBe('stop');
  expect(asked.max_completion_tokens).toBeGreaterThan(28_000);
  expect(asked.max_completion_tokens).toBeLessThan(32_768);
});

test('a server elsewhere is marked as leaving this Mac', async () => {
  const { url } = await serve(
    answer({ '/v1/models': { data: [{ id: 'm' }] } }),
  );
  expect(await otherServer(url).list()).toMatchObject({ cloud: false });
  expect(await otherServer('http://nas.invalid:1').list()).toMatchObject({
    cloud: true,
    note: 'Not answering',
    models: [],
  });
  expect(serverAddress('127.0.0.1:8080/v1/')).toBe('http://127.0.0.1:8080');
  for (const bad of ['file:///etc/passwd', 'not an address', 'http://a:b@c'])
    expect(() => serverAddress(bad)).toThrow('Enter an address');
});

test('a stopped local server starts on demand and restarts when the preference is on', async () => {
  const { url, stop } = await serve(
    answer({ '/v1/models': { data: [{ id: 'mine' }] } }),
  );
  const data = folder();
  const starts = join(data, 'starts');
  writeFileSync(starts, '');
  const launch = new ServerLaunch({
    name: 'Test server',
    log: join(data, 'model-server.log'),
    program: () => ({
      command: process.execPath,
      args: [
        '-e',
        String.raw`const [port, starts] = process.argv.slice(1);
require('node:http').createServer((request, response) => {
  if (request.url === '/quit') process.exit(1);
  response.end(JSON.stringify({ data: [{ id: 'mine' }] }));
}).listen(Number(port), '127.0.0.1', () => {
  require('node:fs').appendFileSync(starts, 'start\n');
});`,
        new URL(url).port,
        starts,
      ],
    }),
  });
  onTestFinished(() => launch.close());
  const place = otherServer(url, launch);
  let automatic = false;
  const startup = { automatic: () => automatic };
  expect(await place.list()).toMatchObject({ models: [{ id: 'mine' }] });
  await expect(otherServer(`${url}/wrong`, launch).start?.()).rejects.toThrow(
    'answered with an error (404)',
  );
  expect(readFileSync(starts, 'utf8')).toBe('');
  await stop();

  expect(await place.list()).toMatchObject({ canStart: true, models: [] });
  await expect(place.open('mine', startup)).rejects.toThrow('isn’t running');
  expect(readFileSync(starts, 'utf8')).toBe('');
  const { provider } = await place.open('mine', { ...startup, manual: true });
  const reach = () =>
    provider.auth.apiKey?.resolve({
      ctx: {
        env: () => Promise.resolve(undefined),
        fileExists: () => Promise.resolve(false),
      },
      signal: new AbortController().signal,
    });
  expect(readFileSync(starts, 'utf8')).toBe('start\n');
  await fetch(`${url}/quit`).catch(() => undefined);
  await expect(reach()).rejects.toThrow('isn’t running');
  automatic = true;
  await Promise.all([reach(), reach()]);
  expect(readFileSync(starts, 'utf8')).toBe('start\nstart\n');
});

const bytes = Buffer.from('0123456789'.repeat(1000));
const sha256 = createHash('sha256').update(bytes).digest('hex');

/** Serves `bytes`, honours ranges, and can hang up partway. */
async function files() {
  const seen: (string | undefined)[] = [];
  const state = {
    cutAt: 0,
    body: bytes,
    seen,
    hangUp: () => undefined as void,
  };
  const { url } = await serve((request, response) => {
    seen.push(request.headers.range);
    const from = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1]);
    const start = Number.isNaN(from) ? 0 : from;
    response.writeHead(start ? 206 : 200, {
      'Content-Length': state.body.length - start,
    });
    if (!state.cutAt) {
      response.end(state.body.subarray(start));
      return;
    }
    state.hangUp = () => {
      response.destroy();
    };
    response.write(state.body.subarray(start, state.cutAt));
  });
  return { url, state };
}

test('a download that was cut off carries on where it stopped', async () => {
  const { url, state } = await files();
  const path = join(folder(), 'model.gguf');
  const fetchIt = () =>
    download({
      url,
      path,
      size: bytes.length,
      sha256,
      signal: new AbortController().signal,
      progress: done => {
        if (done === state.cutAt) state.hangUp();
      },
      free: () => 1e12,
    });
  state.cutAt = 4000;
  await expect(fetchIt()).rejects.toThrow('cut off');
  expect(existsSync(path)).toBe(false);
  state.cutAt = 0;
  await fetchIt();
  expect(state.seen).toEqual([undefined, 'bytes=4000-']);
  expect(readFileSync(path).equals(bytes)).toBe(true);
});

test('a damaged file is never used, and a full disk is never filled', async () => {
  const { url, state } = await files();
  const path = join(folder(), 'model.gguf');
  const options = {
    url,
    path,
    size: bytes.length,
    sha256,
    signal: new AbortController().signal,
    progress: () => undefined,
  };
  await expect(download({ ...options, free: () => 1e9 })).rejects.toThrow(
    'Free up 5 GB',
  );
  expect(state.seen).toEqual([]);
  state.body = Buffer.from(bytes).fill('x', 0, 10);
  await expect(download({ ...options, free: () => 1e12 })).rejects.toThrow(
    'arrived damaged',
  );
  expect(existsSync(path)).toBe(false);
  expect(existsSync(`${path}.part`)).toBe(false);
});

/** A stand-in for llama-server that insists on its key. */
function fakeLlama(at: string) {
  const path = join(at, 'llama-server');
  writeFileSync(
    path,
    `#!${process.execPath}
const args = process.argv;
const port = Number(args[args.indexOf('--port') + 1]);
require('node:http').createServer((request, response) => {
  const open = request.url === '/health' ||
    request.headers.authorization === 'Bearer ' + process.env.LLAMA_API_KEY;
  if (request.url === '/quit') process.exit(1);
  response.statusCode = open ? 200 : 401;
  response.end(JSON.stringify({ default_generation_settings: { n_ctx: 32768 } }));
}).listen(port, '127.0.0.1');
`,
  );
  chmodSync(path, 0o755);
  return path;
}

test('a downloaded model runs behind its own key and restarts after a crash', async () => {
  const { url: hub } = await files();
  const data = folder();
  const added: ModelFile = {
    id: 'mine',
    label: 'Mine',
    repo: 'me/mine',
    revision: 'a'.repeat(40),
    file: 'mine.gguf',
    size: bytes.length,
    sha256,
  };
  const settings = { models: [added], modelServer: null };
  const llama = new Llama({ data, program: fakeLlama(data), memory: 16, hub });
  const listed = async () =>
    (await llama.place(settings).list())?.models.find(({ id }) => id === 'mine')
      ?.ready;
  expect(await listed()).toBe('download');
  await expect(llama.place(settings).open('mine')).rejects.toThrow(
    'isn’t downloaded yet',
  );
  await llama.download('mine', settings, {
    signal: new AbortController().signal,
    progress: () => undefined,
  });
  expect(await listed()).toBe('yes');

  let automatic = false;
  const startup = { automatic: () => automatic };
  await expect(llama.place(settings).open('mine', startup)).rejects.toThrow(
    'Select the model in Settings to start it.',
  );
  const { provider } = await llama
    .place(settings)
    .open('mine', { ...startup, manual: true });
  const reach = async () => {
    const found = await provider.auth.apiKey?.resolve({
      ctx: {
        env: () => Promise.resolve(undefined),
        fileExists: () => Promise.resolve(false),
      },
      signal: new AbortController().signal,
    });
    return { url: found?.auth.baseUrl ?? '', key: found?.auth.apiKey ?? '' };
  };
  const first = await reach();
  expect((await fetch(`${first.url}/chat`)).status).toBe(401);
  const { pid } = JSON.parse(
    readFileSync(join(data, 'llama.json'), 'utf8'),
  ) as { pid: number };
  await fetch(new URL('/quit', first.url)).catch(() => undefined);
  // The exit is noticed a moment later, so ask until there's a new one.
  await expect.poll(() => reach().catch(() => undefined)).toBeUndefined();
  automatic = true;
  await expect.poll(async () => (await reach()).key).not.toBe(first.key);
  const second = await reach();
  expect(
    (
      await fetch(`${second.url}/chat`, {
        headers: { Authorization: `Bearer ${second.key}` },
      })
    ).status,
  ).toBe(200);
  await llama.close();
  await expect(fetch(second.url)).rejects.toThrow();
  expect(() => process.kill(pid, 0)).toThrow();
});

test('this Mac’s memory decides what is suggested', async () => {
  const best = async (memory: number) => {
    const llama = new Llama({ data: folder(), program: '', memory });
    const models = (await llama.place(none).list())?.models ?? [];
    return [
      models.find(model => model.best)?.label,
      models.filter(({ ready }) => ready === 'too big').length,
    ];
  };
  expect(await best(36)).toEqual(['Qwen3.8 27B', 0]);
  expect(await best(24)).toEqual(['gpt-oss 20B', 1]);
  expect(await best(16)).toEqual(['Qwen3.5 9B', 2]);
});

test('a model added by name gets the file that suits a Mac, pinned', async () => {
  const lfs = { sha256 };
  const { url: hub } = await serve(
    answer({
      '/api/models/me/Nice-7B-GGUF?blobs=true': {
        sha: 'b'.repeat(40),
        siblings: [
          { rfilename: 'mmproj-F16.gguf', size: 1, lfs },
          { rfilename: 'Nice-7B-Q8_0.gguf', size: 8, lfs },
          { rfilename: 'Nice-7B-Q4_K_M.gguf', size: 4, lfs },
        ],
      },
      '/api/models/me/Tensors?blobs=true': { sha: 'c', siblings: [] },
    }),
  );
  const llama = new Llama({ data: folder(), program: '', memory: 16, hub });
  expect(
    await llama.find('https://huggingface.co/me/Nice-7B-GGUF'),
  ).toMatchObject({
    label: 'Nice 7B',
    file: 'Nice-7B-Q4_K_M.gguf',
    revision: 'b'.repeat(40),
  });
  await expect(llama.find('me/Tensors')).rejects.toThrow('no single GGUF');
  await expect(llama.find('me/None')).rejects.toThrow('has no model called');
  await expect(llama.find('../../etc')).rejects.toThrow('Hugging Face name');
});

test('splash list supplies model IDs and sizes without serving a model', async () => {
  const data = folder();
  const program = join(data, 'splash');
  writeFileSync(
    program,
    `#!/bin/sh
[ "$1" = list ] || exit 1
cat <<'EOF'
unsloth/Qwen4-35B-A3B-MLX-4bit  36.25 GB  ee9d21074442
unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M  31.00 GB  ee9d21074442, 0123456789ab
unsloth/Missing-GGUF  0.00 GB  0123456789ab files missing
EOF
`,
    { mode: 0o755 },
  );
  const model = {
    id: 'unsloth/Qwen4-35B-A3B-MLX-4bit',
    owned_by: 'other',
    max_model_len: 262_144,
  };
  const { url } = await serve(answer({ '/v1/models': { data: [model] } }));
  vi.stubEnv('SPLASH_PORT', new URL(url).port);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const splash = new Splash({ data, program });
  expect(await splash.list()).toMatchObject({
    note: 'Not running',
    models: [
      {
        id: 'unsloth/Qwen4-35B-A3B-MLX-4bit',
        label: 'Qwen4 35B A3B',
        size: 36.25e9,
      },
      {
        id: 'unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M',
        label: 'Qwen4 35B A3B (UD-Q4_K_M)',
        size: 31e9,
      },
    ],
  });
  model.owned_by = 'splash';
  expect(await splash.list()).toMatchObject({ note: 'Running' });
});

test('Splash reuses only the selected model and leaves the external server running', async () => {
  const data = folder();
  const program = join(data, 'splash');
  const id = 'owner/model:4bit';
  writeFileSync(
    program,
    `#!${process.execPath}
if (process.argv[2] === 'list') {
  console.log('${id}  4.00 GB  0123456789ab');
} else {
  const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
  require('node:fs').writeFileSync('${join(data, 'args')}', process.argv.join(' '));
  require('node:http').createServer((request, response) => {
    if (request.url !== '/ready' && request.headers.authorization !== 'Bearer ' + process.env.SPLASH_API_KEY)
      response.statusCode = 401;
    response.end(JSON.stringify({ data: [{ id: '${id}', max_model_len: 131072 }] }));
  }).listen(port, '127.0.0.1');
}
`,
    { mode: 0o755 },
  );
  const model = { id, owned_by: 'splash', max_model_len: 262_144 };
  const { url } = await serve(answer({ '/v1/models': { data: [model] } }));
  vi.stubEnv('SPLASH_PORT', new URL(url).port);
  const splash = new Splash({ data, program });
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    await splash.close();
  });
  let automatic = false;
  const startup = { automatic: () => automatic };
  const { provider } = await splash.open(id, startup);
  expect(provider.getModels()[0]?.contextWindow).toBe(262_144);
  const reach = async () =>
    (
      await provider.auth.apiKey?.resolve({
        ctx: {
          env: () => Promise.resolve(undefined),
          fileExists: () => Promise.resolve(false),
        },
        signal: new AbortController().signal,
      })
    )?.auth;
  expect(await reach()).toMatchObject({
    baseUrl: url + '/v1',
    apiKey: 'local',
  });
  await splash.open(id, { ...startup, manual: true });
  expect(existsSync(join(data, 'splash.json'))).toBe(false);
  model.owned_by = 'other';
  await expect(reach()).rejects.toThrow('isn’t running');
  model.owned_by = 'splash';
  model.id = 'owner/model:8bit';
  await expect(reach()).rejects.toThrow('isn’t running');
  automatic = true;
  const fallback = await reach();
  expect(fallback?.baseUrl).not.toBe(url + '/v1');
  expect(existsSync(join(data, 'splash.json'))).toBe(true);
  // Splash decides how much room there is and how much the model thinks.
  const args = readFileSync(join(data, 'args'), 'utf8');
  expect(args).toContain('serve');
  expect(args).not.toMatch(/--max-context|--reasoning-effort/);
  const own = await splash.open(id, startup);
  expect(own.provider.getModels()[0]?.contextWindow).toBe(131_072);
  await splash.close();
  expect((await fetch(url + '/v1/models')).ok).toBe(true);
});

test('Splash waits for a server that is still loading its model', async () => {
  const data = folder();
  const program = join(data, 'splash');
  const id = 'owner/model:4bit';
  writeFileSync(
    program,
    `#!${process.execPath}
if (process.argv[2] === 'list') console.log('${id}  4.00 GB  0123456789ab');
`,
    { mode: 0o755 },
  );
  const { url } = await serve(
    answer({
      '/v1/models': {
        data: [{ id, owned_by: 'splash', max_model_len: 262_144 }],
      },
    }),
  );
  vi.stubEnv('SPLASH_PORT', new URL(url).port);
  // As if the model took a minute to load: any shorter wait runs out.
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation(ms =>
      ms < 60_000
        ? AbortSignal.abort(new DOMException('Too slow', 'TimeoutError'))
        : new AbortController().signal,
    );
  const splash = new Splash({ data, program });
  onTestFinished(async () => {
    timeout.mockRestore();
    vi.unstubAllEnvs();
    await splash.close();
  });
  const { provider } = await splash.open(id, { automatic: () => true });
  expect(provider.getModels()[0]?.contextWindow).toBe(262_144);
  expect(existsSync(join(data, 'splash.json'))).toBe(false);
});

test('no server starts when starting them is off, even for a chosen model', async () => {
  const data = folder();
  const started = join(data, 'started');
  const program = join(data, 'splash');
  const id = 'owner/model:4bit';
  writeFileSync(
    program,
    `#!${process.execPath}
if (process.argv[2] === 'list') console.log('${id}  4.00 GB  0123456789ab');
else require('node:fs').writeFileSync('${started}', '');
`,
    { mode: 0o755 },
  );
  const { url, stop } = await serve(answer({}));
  await stop();
  const { port } = new URL(url);
  vi.stubEnv('SPLASH_PORT', port);
  const splash = new Splash({ data, program, startServers: false });
  const settings = {
    ...none,
    modelServer: url,
    modelServerStartup: {
      address: url,
      command: process.execPath,
      args: ['-e', `require('node:fs').writeFileSync('${started}', '')`],
    },
  };
  const models = realModels({ data, program: 'none', startServers: false });
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    await splash.close();
    await models.close();
  });
  const startup = { manual: true, automatic: () => true };
  await expect(splash.open(id, startup)).rejects.toThrow(
    `Start it first: splash serve --model ${id} --port ${port}`,
  );
  await expect(
    models.open({ provider: 'server', id: 'mine' }, settings, startup),
  ).rejects.toThrow('isn’t running');
  await expect(models.start?.('server', settings)).rejects.toThrow(
    'Start it yourself',
  );
  expect(existsSync(started)).toBe(false);
});

test('Splash offers the effort levels its server reports and is asked for the chosen one', async () => {
  const data = folder();
  const program = join(data, 'splash');
  const id = 'unsloth/Qwen4-35B-A3B-MLX-4bit';
  writeFileSync(program, `#!/bin/sh\necho '${id}  36.25 GB  ee9d21074442'\n`, {
    mode: 0o755,
  });
  // What Splash 1.9.3 answers for Qwen4.
  const reasoning = {
    thinks: true,
    efforts: ['low', 'high', 'xhigh'],
    default: 'high',
    off: true,
  };
  const model = { id, owned_by: 'splash', max_model_len: 262_144, reasoning };
  let asked: { reasoning_effort?: string } = {};
  const { url } = await serve((request, response) => {
    if (request.url === '/v1/models') {
      response.end(JSON.stringify({ data: [model] }));
      return;
    }
    let body = '';
    request.on('data', chunk => (body += String(chunk)));
    request.on('end', () => {
      asked = JSON.parse(body) as typeof asked;
      response.setHeader('content-type', 'text/event-stream');
      response.end(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  vi.stubEnv('SPLASH_PORT', new URL(url).port);
  const splash = new Splash({ data, program });
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    await splash.close();
  });
  const sent = async (effort?: ModelEffort) => {
    const { provider } = await splash.open(id, undefined, effort);
    const models = createModels();
    models.setProvider(provider);
    const found = models.getModel('splash', id);
    if (!found) throw new Error('No model.');
    await models
      .streamSimple(found, {
        messages: [{ role: 'user', content: 'Hello', timestamp: 0 }],
      })
      .result();
    return asked.reasoning_effort;
  };
  expect((await splash.open(id)).efforts).toEqual([
    'off',
    'low',
    'high',
    'xhigh',
  ]);
  expect(await sent('xhigh')).toBe('xhigh');
  expect(await sent('off')).toBe('none');
  // Without a choice, Splash decides.
  expect(await sent()).toBeUndefined();

  // A server that fixes the effort itself reports none to choose from.
  Object.assign(reasoning, {
    thinks: null,
    efforts: [],
    default: null,
    off: false,
  });
  expect((await splash.open(id)).efforts).toEqual([]);
});

function memorySecrets() {
  const kept = new Map<string, string>();
  const secrets: Secrets = {
    read: name => Promise.resolve(kept.get(name)),
    write: (name, value) => {
      if (value === undefined) kept.delete(name);
      else kept.set(name, value);
      return Promise.resolve();
    },
  };
  return { kept, secrets };
}

test('a Gemini key is checked, kept in the Keychain, and forgotten on request', async () => {
  const { kept, secrets } = memorySecrets();
  const make = () =>
    new CloudModels({
      secrets,
      checkKey: key =>
        key.startsWith('good')
          ? Promise.resolve()
          : Promise.reject(new Error('Google didn’t accept that key.')),
    });
  const cloud = make();
  const gemini = cloud.place('gemini');
  expect(await gemini.list()).toMatchObject({ signedIn: false, cloud: true });
  await expect(gemini.open('gemini-helium')).rejects.toThrow('Add your');
  await expect(cloud.addGeminiKey('bad')).rejects.toThrow('didn’t accept');
  expect(kept.size).toBe(0);
  await cloud.addGeminiKey('good');

  // Another start of the daemon finds it again.
  const later = make().place('gemini');
  expect(await later.list()).toMatchObject({ signedIn: true });
  const { provider } = await later.open('gemini-helium');
  const found = await provider.auth.apiKey?.resolve({
    ctx: {
      env: () => Promise.resolve(undefined),
      fileExists: () => Promise.resolve(false),
    },
    signal: new AbortController().signal,
  });
  expect(found?.auth.apiKey).toBe('good');

  // A model that's already open answers with the new key. A bad one changes nothing.
  const open = await cloud.place('gemini').open('gemini-helium');
  const keyInUse = async () =>
    (
      await open.provider.auth.apiKey?.resolve({
        ctx: {
          env: () => Promise.resolve(undefined),
          fileExists: () => Promise.resolve(false),
        },
        signal: new AbortController().signal,
      })
    )?.auth.apiKey;
  await expect(cloud.addGeminiKey('bad')).rejects.toThrow('didn’t accept');
  expect(await keyInUse()).toBe('good');
  await cloud.addGeminiKey('good-new');
  expect(await keyInUse()).toBe('good-new');
  await cloud.signOut('gemini');
  expect(kept.size).toBe(0);
});

test('Gemini features Google’s current models and lists the rest after them', async () => {
  const { secrets } = memorySecrets();
  const group = await new CloudModels({ secrets }).place('gemini').list();
  const models = group?.models ?? [];
  const current = models.filter(({ featured }) => featured);
  expect(current.map(({ id, label, note }) => [id, label, note])).toEqual([
    ['gemini-4-carbon', 'Gemini 4 Carbon', 'Most capable, slower'],
    ['gemini-4-neon', 'Gemini 4 Neon', 'Capable'],
    ['gemini-helium', 'Gemini Helium', 'Recommended, fast'],
    ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite', 'Fastest, cheapest'],
  ]);
  expect(models.slice(0, current.length)).toEqual(current);
  expect(models.filter(({ best }) => best).map(({ id }) => id)).toEqual([
    'gemini-helium',
  ]);
  const rest = models.slice(current.length);
  expect(rest).toContainEqual(
    expect.objectContaining({ id: 'gemini-4-argon', note: '' }),
  );
  expect(rest).toContainEqual(
    expect.objectContaining({ id: 'gemini-2.5-pro', note: 'Older' }),
  );
  const ids = models.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  // These can't do an agent's work.
  expect(ids.filter(id => /^deep-research|robotics/.test(id))).toEqual([]);
});

test('Gemini models offer the effort levels Google accepts for each', async () => {
  const { secrets } = memorySecrets();
  const group = await new CloudModels({ secrets }).place('gemini').list();
  const efforts = Object.fromEntries(
    (group?.models ?? []).map(model => [model.id, model.efforts]),
  );
  expect(efforts).toMatchObject({
    'gemini-helium': ['minimal', 'low', 'medium', 'high', 'xhigh'],
    'gemini-4-neon': ['low', 'medium', 'high', 'xhigh'],
    'gemini-4-carbon': ['low', 'medium', 'high'],
    'gemini-3.5-flash-lite': ['minimal', 'low', 'medium', 'high'],
    'gemini-2.5-flash': ['off', 'minimal', 'low', 'medium', 'high'],
    // Google refuses to turn reasoning off for this one.
    'gemini-2.5-pro': ['minimal', 'low', 'medium', 'high'],
    'gemma-4-31b-it': ['minimal', 'high'],
  });
});

test('a model alias that can change is neither listed nor opened', async () => {
  const { secrets } = memorySecrets();
  const cloud = new CloudModels({ secrets, checkKey: () => Promise.resolve() });
  await cloud.addGeminiKey('good');
  const gemini = cloud.place('gemini');
  const ids = (await gemini.list())?.models.map(({ id }) => id);
  expect(ids?.filter(id => id.endsWith('-latest'))).toEqual([]);
  await expect(gemini.open('gemini-flash-lite-latest')).rejects.toThrow(
    'no longer has that model',
  );
});

test('Gemini Helium is sent thinking levels and tool call IDs', () => {
  const model = googleProvider()
    .getModels()
    .find(({ id }) => id === 'gemini-helium');
  if (!model) throw new Error('Gemini Helium is missing.');
  expect(usesGoogleThinkingLevel(model)).toBe(true);
  expect(requiresToolCallId(model.id)).toBe(true);
});

test('a saved Codex credential requires signing in to ChatGPT again', async () => {
  const { kept, secrets } = memorySecrets();
  kept.set(
    'openai-codex',
    JSON.stringify({
      type: 'oauth',
      access: 'a',
      refresh: 'r',
      expires: 4e12,
      accountId: 'x',
    }),
  );
  const cloud = new CloudModels({ secrets });
  const place = cloud.place('chatgpt');
  expect(await place.list()).toMatchObject({ signedIn: false });
  await expect(place.open('gpt-6.2-sol')).rejects.toThrow('Sign in to ChatGPT');
});

test('ChatGPT selects a visible plan model and clears credentials on sign-out', async () => {
  const { kept, secrets } = memorySecrets();
  kept.set(
    'openai',
    JSON.stringify({
      type: 'oauth',
      access: 'fixture-token',
      refresh: 'fixture-refresh',
      clientId: 'fixture-client',
      scopes: ['chatgpt.tokens.use.direct'],
      expires: 4e12,
    }),
  );
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      models: [
        { slug: 'gpt-6.2-sol', visibility: 'list' },
        { slug: 'gpt-6.2-astra', visibility: 'hide' },
      ],
    }),
  );
  const cloud = new CloudModels({ secrets, request });
  expect(await cloud.place('chatgpt').list()).toMatchObject({
    signedIn: true,
    models: [{ id: 'gpt-6.2-sol', note: 'Recommended', best: true }],
  });
  const chosen = await cloud.place('chatgpt').open('gpt-6.2-sol');
  expect(chosen.id).toBe('gpt-6.2-sol');
  expect(chosen.provider.id).toBe('openai');
  const write = vi.spyOn(secrets, 'write');
  await cloud.signOut('chatgpt');
  expect(write.mock.calls).toEqual([['openai', undefined]]);
  expect(kept.size).toBe(0);
  expect(await cloud.place('chatgpt').list()).toMatchObject({
    signedIn: false,
  });
});
