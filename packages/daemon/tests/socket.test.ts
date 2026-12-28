import { connectToDaemon } from '@nightwatch/daemon/client';
import { serve, sockets } from '@nightwatch/daemon';
import { startHarness } from '@nightwatch/testkit';
import { stat } from 'node:fs/promises';
import { expect, test } from 'vitest';

test('the app’s socket is private, answers, and pushes changes', async () => {
  await using h = await startHarness({ serve: true });
  const { app } = sockets(h.data);
  expect((await stat(app)).mode & 0o777).toBe(0o600);
  const changed = Promise.withResolvers<string>();
  const client = await connectToDaemon(app, {
    event(event) {
      if (event.type === 'state' && event.state.setup.stage === 'job')
        changed.resolve(event.state.model?.label ?? '');
    },
  });
  await client.call('chooseModel', { provider: 'ollama', id: 'test-model' });
  expect(await changed.promise).toBe('Test model');
  await expect(
    client.call('chooseModel', { provider: 'ollama', id: 'nope' }),
  ).rejects.toThrow('no longer there');
  client.close();
});

test('the inspection socket can look but never approve', async () => {
  await using h = await startHarness({ serve: true });
  const client = await connectToDaemon(sockets(h.data).inspect);
  expect((await client.call('state')).setup.stage).toBe('model');
  await expect(
    client.call('approve', { heldId: 'x', include: ['1'], edits: {} }),
  ).rejects.toThrow('isn’t available here');
  await expect(client.call('resetSetup')).rejects.toThrow('isn’t available');
  client.close();
});

test('a second daemon steps aside', async () => {
  await using h = await startHarness({ serve: true });
  expect(await serve(h.options)).toBeUndefined();
});

test('of several started at once, one runs', async () => {
  await using h = await startHarness();
  // The lock is taken before anything is opened, so losers touch nothing.
  await h.daemon.close();
  const started = await Promise.all([1, 2, 3].map(() => serve(h.options)));
  const running = started.filter(one => one !== undefined);
  expect(running).toHaveLength(1);
  await running[0]?.stop();
});

test('a connection that never opened is not reported as lost', async () => {
  await using h = await startHarness();
  let lost = 0;
  await expect(
    connectToDaemon(sockets(h.data).app, { closed: () => (lost += 1) }),
  ).rejects.toThrow();
  await new Promise(setImmediate);
  expect(lost).toBe(0);
});
