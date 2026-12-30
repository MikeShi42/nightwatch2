import {
  CloudModels,
  download,
  Llama,
  lmStudio,
  modelLabel,
  ollama,
  omlx,
  otherServer,
  serverAddress,
  Splash,
  type Secrets,
} from '@nightwatch/daemon';
import type { ModelFile } from '@nightwatch/shared';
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
  ['qwen3.8:27b-mlx', 'Qwen3.8 27B'],
  ['gemma4:e4b', 'Gemma4 E4B'],
  ['nanbeige/Nanbeige4.3-3B:q4_k_m', 'Nanbeige4.3 3B'],
])('%s reads as %s', (id, label) => {
  expect(modelLabel(id)).toBe(label);
});

test('another program on oMLX’s port is not taken for oMLX', async () => {
  const mine = { id: 'Qwen3.8-27B-4bit', owned_by: 'omlx', model_type: 'llm' };
  const omlxServer = await serve(
    answer({
      '/v1/models': {
        data: [
          mine,
          { id: 'words', owned_by: 'omlx', model_type: 'embedding' },
        ],
      },
    }),
  );
  const other = await serve(
    answer({ '/v1/models': { data: [{ id: 'x', owned_by: 'splash' }] } }),
  );
  const found = await omlx(omlxServer.url).list();
  expect(found?.models.map(({ id }) => id)).toEqual(['Qwen3.8-27B-4bit']);
  expect(await omlx(other.url).list()).toBeNull();
});

test('a model with too little room says so before any agent uses it', async () => {
  const { url } = await serve(
    answer({
      '/api/v0/models': {
        data: [
          {
            id: 'small',
            type: 'llm',
            capabilities: ['tool_use'],
            loaded_context_length: 4096,
          },
          { id: 'no-tools', type: 'llm' },
        ],
      },
      '/v1/chat/completions': {},
    }),
  );
  const place = lmStudio(url);
  expect((await place.list())?.models).toHaveLength(1);
  await expect(place.open('small')).rejects.toThrow(
    'Raise its context length in LM Studio',
  );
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
        key === 'good'
          ? Promise.resolve()
          : Promise.reject(new Error('Google didn’t accept that key.')),
    });
  const cloud = make();
  const gemini = cloud.place('gemini');
  expect(await gemini.list()).toMatchObject({ signedIn: false, cloud: true });
  await expect(gemini.open('gemini-flash-latest')).rejects.toThrow('Add your');
  await expect(cloud.addGeminiKey('bad')).rejects.toThrow('didn’t accept');
  expect(kept.size).toBe(0);
  await cloud.addGeminiKey('good');

  // Another start of the daemon finds it again.
  const later = make().place('gemini');
  expect(await later.list()).toMatchObject({ signedIn: true });
  const { provider } = await later.open('gemini-flash-latest');
  const found = await provider.auth.apiKey?.resolve({
    ctx: {
      env: () => Promise.resolve(undefined),
      fileExists: () => Promise.resolve(false),
    },
    signal: new AbortController().signal,
  });
  expect(found?.auth.apiKey).toBe('good');
  await cloud.signOut('gemini');
  expect(kept.size).toBe(0);
});

test('ChatGPT starts on the newest Sol, never on Astra', async () => {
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
  const place = new CloudModels({ secrets }).place('chatgpt');
  expect((await place.open('best')).label).toBe('ChatGPT, GPT-6.2 Sol');
  const models = (await place.list())?.models ?? [];
  expect(
    models.filter(model => model.featured).map(model => model.label),
  ).toEqual(['GPT-6.2 Astra', 'GPT-6.2 Sol', 'GPT-6.1 Terra', 'GPT-6 Luna']);
  expect(models[1]).toMatchObject({ id: 'best', label: 'GPT-6.2 Sol' });
  expect(models[1]?.efforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  // The same model isn't there twice.
  expect(models.filter(({ label }) => label === 'GPT-6.2 Sol')).toHaveLength(1);
  const cloud = new CloudModels({ secrets });
  expect(await cloud.chatGptSearchReady()).toBe(false);
  await expect(
    cloud.searchWithChatGpt({ provider: 'chatgpt', id: 'best' }, 'tents'),
  ).rejects.toThrow('Connect ChatGPT');
});

test('OpenAI web search uses the authorized plan model and returns hosted citations', async () => {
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
  const event = {
    type: 'response.completed',
    response: {
      output: [
        {
          type: 'web_search_call',
          status: 'completed',
          action: {
            sources: [
              { url: 'https://shop.example/tent' },
              { url: 'https://reviews.example/tent' },
            ],
          },
        },
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: 'A two-person tent. [source]',
              annotations: [
                {
                  type: 'url_citation',
                  title: 'Tent shop',
                  url: 'https://shop.example/tent',
                  start_index: 19,
                },
              ],
            },
          ],
        },
      ],
    },
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        models: [
          { slug: 'gpt-6.2-sol', visibility: 'list' },
          { slug: 'gpt-6.2-astra', visibility: 'hide' },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response(`data: ${JSON.stringify(event)}\n\n`))
    .mockResolvedValueOnce(
      new Response(
        `data: ${JSON.stringify({ ...event, response: { output: event.response.output.slice(1) } })}\n\n`,
      ),
    );
  const cloud = new CloudModels({ secrets, request });
  expect(await cloud.chatGptSearchReady()).toBe(true);
  const chosen = await cloud.place('chatgpt').open('best');
  expect(chosen.id).toBe('gpt-6.2-sol');
  expect(chosen.provider.id).toBe('openai');
  const ref = { provider: 'chatgpt', id: 'best' } as const;
  expect(await cloud.searchWithChatGpt(ref, 'tent')).toEqual([
    {
      title: 'Tent shop',
      url: 'https://shop.example/tent',
      text: 'A two-person tent.',
    },
    {
      title: 'https://reviews.example/tent',
      url: 'https://reviews.example/tent',
      text: '',
    },
  ]);
  const [url, init] = request.mock.calls[1] ?? [];
  expect(url).toBe('https://api.openai.com/v1/responses');
  expect(new Headers(init?.headers).get('authorization')).toBe(
    'Bearer fixture-token',
  );
  const payload: unknown =
    typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
  expect(payload).toMatchObject({
    model: 'gpt-6.2-sol',
    tools: [{ type: 'web_search' }],
    tool_choice: 'required',
    store: false,
    stream: true,
  });
  await expect(cloud.searchWithChatGpt(ref, 'tent')).rejects.toThrow(
    'didn’t complete a web search',
  );
});
