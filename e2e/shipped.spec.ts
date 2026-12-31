/**
 * The programs and files that ship, as they ship: nothing here runs from
 * source. `NIGHTWATCH_APP` points it at a packaged app instead of the build.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connectToDaemon } from '@nightwatch/daemon/client';
import { sockets } from '@nightwatch/daemon/paths';
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { openApp, shipped } from './app.ts';

interface Asked {
  messages: { role: string; content: unknown }[];
}

/** Speaks OpenAI's API, and calls one tool for each message it is sent. */
async function modelServer(calls: { name: string; args: object }[]) {
  const heard: string[] = [];
  const server = createServer((request, response) => {
    if (request.method === 'GET') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ data: [{ id: 'stand-in' }] }));
      return;
    }
    let body = '';
    request.on('data', chunk => (body += String(chunk)));
    request.on('end', () => {
      const { messages } = JSON.parse(body) as Asked;
      const last = messages.at(-1);
      if (last?.role === 'tool') heard.push(JSON.stringify(last.content));
      const call = calls.shift();
      const delta = call
        ? {
            tool_calls: [
              {
                index: 0,
                id: `call-${calls.length}`,
                type: 'function',
                function: {
                  name: call.name,
                  arguments: JSON.stringify(call.args),
                },
              },
            ],
          }
        : { content: 'All done.' };
      const chunk = (choice: object) =>
        `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'stand-in', choices: [{ index: 0, ...choice }] })}\n\n`;
      response.setHeader('Content-Type', 'text/event-stream');
      response.end(
        chunk({ delta: { role: 'assistant', ...delta }, finish_reason: null }) +
          chunk({ delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }) +
          'data: [DONE]\n\n',
      );
    });
  });
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    heard,
    address: `http://127.0.0.1:${port}`,
    [Symbol.dispose]() {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** The shipped app and its own daemon, in folders of their own. */
async function startShipped() {
  const root = await mkdtemp(join(tmpdir(), 'nw-ship-'));
  const folders = { home: join(root, 'home'), data: join(root, 'data') };
  const app = await openApp(folders);
  await expect(app.page.getByRole('heading', { level: 1 })).toHaveText(
    'Where should your agents think?',
  );
  const gone = Promise.withResolvers<void>();
  const client = await connectToDaemon(sockets(folders.data).app, {
    closed: gone.resolve,
  });
  return {
    app,
    client,
    data: folders.data,
    async [Symbol.asyncDispose]() {
      await app.close();
      const { pid } = JSON.parse(
        await readFile(join(folders.data, 'daemon.json'), 'utf8'),
      ) as { pid: number };
      process.kill(pid, 'SIGTERM');
      await gone.promise;
      client.close();
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

test('the shipped daemon bundles one ChatGPT sign-in', async () => {
  const daemon = await readFile(join(shipped.files, 'daemon.mjs'), 'utf8');
  expect(daemon).toContain('chatgpt.tokens.use.direct');
  expect(daemon.includes('https://chatgpt.com/backend-api')).toBe(false);
});

test('everything agents build with is in the app', async () => {
  using model = await modelServer([
    { name: 'run_code', args: { code: 'return 6 * 7;' } },
    { name: 'use_database', args: { sql: 'SELECT 40 + 2 AS answer' } },
    { name: 'see_built', args: { name: 'Bars' } },
    { name: 'read_skill', args: { name: 'travel-planner' } },
    {
      name: 'show_page',
      args: {
        name: 'Report',
        headline: 'It all works',
        body: '<Stats items={[{ name: "A", value: 42 }]} />',
      },
    },
  ]);
  await using night = await startShipped();
  const { app, client } = night;
  await client.call('setModelServer', { address: model.address });
  await client.call('chooseModel', { provider: 'server', id: 'stand-in' });
  await client.call('chooseJob', { job: 'deals' });
  await client.call('createFirstAgent', { details: 'A tent' });
  await client.call('finishSetup');
  await client.call('send', { agentId: 'main', text: 'Try everything.' });
  await expect(app.page.getByText('All done.')).toBeVisible();
  expect(model.heard).toEqual([
    expect.stringContaining('42'),
    expect.stringContaining('42'),
    expect.stringContaining('function Bars'),
    expect.stringContaining('Passports and visas'),
    expect.stringContaining('The user can see it now.'),
  ]);
  await expect(app.page.frameLocator('iframe').getByText('42')).toBeVisible();

  const other = new Client({ name: 'test', version: '1' });
  await other.connect(
    new StdioClientTransport({
      command: shipped.program,
      args: [join(shipped.files, 'mcp.mjs')],
      env: { ELECTRON_RUN_AS_NODE: '1', NIGHTWATCH_DATA: night.data },
    }),
  );
  const seen = await other.callTool({ name: 'nightwatch_state' });
  expect(JSON.stringify(seen.content)).toContain('Deal watch');
  await other.close();

  const { stderr, stdout } = await promisify(execFile)(
    join(shipped.files, 'llama/llama-server'),
    ['--version'],
  );
  expect(stdout + stderr).toContain('version');
});

test('deleting an archived agent deletes its chat and no other', async () => {
  using model = await modelServer([]);
  await using night = await startShipped();
  const { client, data } = night;
  await client.call('setModelServer', { address: model.address });
  await client.call('chooseModel', { provider: 'server', id: 'stand-in' });
  await client.call('chooseJob', { job: 'deals' });
  await client.call('createFirstAgent', { details: 'A tent' });
  await client.call('finishSetup');
  const { agentId } = await client.call('createAgent', { job: 'watch bikes' });
  const chat = async (id: string) =>
    JSON.stringify(await client.call('conversation', { agentId: id }));
  for (const id of ['main', agentId]) {
    await client.call('send', { agentId: id, text: 'Hello' });
    await expect.poll(() => chat(id)).toContain('All done.');
  }
  const chatFiles = async (id: string) =>
    (await readdir(join(data, 'conversations'), { recursive: true })).filter(
      name => basename(name).startsWith(`${id}.sqlite`),
    );
  expect(await chatFiles(agentId)).not.toEqual([]);
  const others = await chatFiles('main');
  expect(others).not.toEqual([]);
  const said = await chat('main');

  await client.call('archiveAgent', { agentId });
  await client.call('deleteAgent', { agentId });

  expect(await chatFiles(agentId)).toEqual([]);
  expect(await chatFiles('main')).toEqual(others);
  expect(await chat('main')).toBe(said);
});
