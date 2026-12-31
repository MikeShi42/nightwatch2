import { startHarness, tasksServer, type Harness } from '@nightwatch/testkit';
import { expect, test } from 'vitest';
import { knownServers } from '../src/known-servers.ts';
import { serverUrl } from '../src/servers.ts';

async function ready() {
  const h = await startHarness();
  await h.setUpInbox();
  await h.api.finishSetup();
  return h;
}
const added = async (h: Harness, address: string) => {
  await h.api.addServer({ address });
  const [server] = h.api.state().servers;
  const connection = server?.id ?? '';
  await h.api.switchConnection({ agentId: 'inbox', connection, on: true });
  return connection;
};

test('a new server is off for everyone, and then every tool asks', async () => {
  await using tasks = await tasksServer();
  await using h = await ready();
  expect(await h.api.addServer({ address: tasks.address })).toEqual({
    needsKey: null,
  });
  const [server] = h.api.state().servers;
  expect(server).toMatchObject({ name: 'Tasks', address: '127.0.0.1' });
  const connection = server?.id ?? '';
  expect(await h.api.whoUses()).toEqual({
    gmail: ['inbox'],
    web: [],
    [connection]: [],
  });
  await h.api.switchConnection({ agentId: 'inbox', connection, on: true });
  expect((await h.api.whoUses())[connection]).toEqual(['inbox']);
  const page = await h.api.permissions({ agentId: 'inbox' });
  const shown = page.connections.find(({ id }) => id === connection);
  // The server's own label groups it, but doesn't earn it a yes.
  expect(shown?.groups).toEqual([
    {
      name: 'Read-only',
      actions: [{ id: 'find.tasks', name: 'Find tasks', access: 'ask' }],
    },
    {
      name: 'Non-reversible',
      actions: [{ id: 'close_task', name: 'Close task', access: 'ask' }],
    },
  ]);
  await expect(h.api.addServer({ address: tasks.address })).rejects.toThrow(
    'already here',
  );
});

test('a held call shows its exact input, happens once, and answers the agent', async () => {
  await using tasks = await tasksServer();
  await using h = await ready();
  await added(h, tasks.address);
  h.model.script(
    'Mailroom',
    [
      { call: 'mcp__Tasks__find_tasks', args: { words: 'gate' } },
      { call: 'mcp__Tasks__close_task', args: { id: 13 } },
    ],
    'Asked.',
  );
  await h.api.runAgent({ agentId: 'inbox' });
  const held = await h.pending();
  expect(tasks.calls).toEqual([]);
  expect(held.map(({ title }) => title)).toEqual([
    'Let Mailroom find tasks',
    'Let Mailroom close task',
  ]);
  expect(held[0]?.items[0]?.body).toBe('words: gate');
  for (const { id, items } of held)
    await h.api.approve({
      heldId: id,
      include: items.map(({ key }) => key),
      edits: {},
    });
  expect(tasks.calls).toEqual([
    ['find', { words: 'gate' }],
    ['close', { id: 13 }],
  ]);
  h.model.script('Mailroom', 'Thanks.');
  h.clock.advance(60_000);
  await h.daemon.idle();
  const heard = JSON.stringify(h.model.heard('Mailroom'));
  expect(heard).toContain('Fix the gate');
  expect(heard).toContain('failed (Locked)');
});

test('once allowed, a tool just works, and removing the server ends it', async () => {
  await using tasks = await tasksServer();
  await using h = await ready();
  const connection = await added(h, tasks.address);
  await h.api.setAccess({
    agentId: 'inbox',
    connection,
    actions: ['find.tasks'],
    access: 'allow',
  });
  const find = { call: 'mcp__Tasks__find_tasks', args: { words: 'gate' } };
  h.model.script('Mailroom', [find], 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  expect(await h.pending()).toEqual([]);
  expect(tasks.calls).toHaveLength(1);

  await h.api.removeServer({ id: connection });
  expect(h.api.state().servers).toEqual([]);
  const { connections } = await h.api.permissions({ agentId: 'inbox' });
  expect(connections.some(({ id }) => id === connection)).toBe(false);
  h.model.script('Mailroom', [find], 'Done.');
  await h.api.runAgent({ agentId: 'inbox' });
  await h.daemon.idle();
  expect(tasks.calls).toHaveLength(1);
});

test('a server that needs a key says so, and the key stays out of the files', async () => {
  await using tasks = await tasksServer({ key: 'k-123' });
  await using h = await ready();
  const { address } = tasks;
  expect((await h.api.addServer({ address })).needsKey).toContain(
    'needs a key',
  );
  expect((await h.api.addServer({ address, key: 'nope' })).needsKey).toContain(
    'didn’t accept',
  );
  expect(h.api.state().servers).toEqual([]);
  expect(h.secrets.size).toBe(0);
  expect((await h.api.addServer({ address, key: 'k-123' })).needsKey).toBe(
    null,
  );
  expect([...h.secrets.values()]).toEqual(['k-123']);
  expect(JSON.stringify(h.api.state())).not.toContain('k-123');
});

test('says plainly what is wrong with an address', async () => {
  await using tasks = await tasksServer();
  await using h = await ready();
  for (const [address, why] of [
    ['http://tasks.example/mcp', 'https'],
    ['https://me:secret@tasks.example', 'Leave the key out'],
    [tasks.address.replace('/mcp', '/other'), '404'],
    ['http://127.0.0.1:1/mcp', 'Nothing at that address'],
  ] as const)
    await expect(h.api.addServer({ address }), address).rejects.toThrow(why);
  expect(h.api.state().connecting).toBe(null);
});

test('a built-in server is on offer until it is added, under our name for it', async () => {
  await using tasks = await tasksServer();
  await using h = await ready();
  h.known.push({ name: 'Chores', note: 'Your chores.', url: tasks.address });
  const offered = () => h.api.state().offers.map(({ name }) => name);
  expect(offered()).toEqual(['Monarch', 'Chores']);

  const connection = await added(h, tasks.address);
  expect(offered()).toEqual(['Monarch']);
  expect(h.api.state().servers).toMatchObject([{ name: 'Chores' }]);
  const { connections } = await h.api.permissions({ agentId: 'inbox' });
  const shown = connections.find(({ id }) => id === connection);
  expect(
    shown?.groups.flatMap(({ actions }) => actions.map(each => each.access)),
  ).toEqual(['ask', 'ask']);

  await h.api.removeServer({ id: connection });
  expect(offered()).toEqual(['Monarch', 'Chores']);
});

test('every built-in server has an address of its own, as it will be kept', () => {
  const urls = knownServers.map(({ url }) => url);
  expect(urls.map(serverUrl)).toEqual(urls);
  expect(new Set(urls).size).toBe(urls.length);
});
