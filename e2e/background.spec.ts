import { expect, test } from '@playwright/test';
import { connectToDaemon } from '@nightwatch/daemon/client';
import { sockets } from '@nightwatch/daemon/paths';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openApp } from './app.ts';

test('the app starts the real daemon, which outlives it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nw-real-'));
  const folders = { home: join(root, 'home'), data: join(root, 'data') };
  try {
    const app = await openApp(folders);
    await expect(app.page.getByRole('heading')).toHaveText(
      'Where should your agents think?',
    );
    await app.close();
    const client = await connectToDaemon(sockets(folders.data).app);
    expect((await client.call('state')).setup.stage).toBe('model');
    client.close();
  } finally {
    const pid = Number(
      await readFile(join(folders.data, 'daemon.pid'), 'utf8'),
    );
    const gone = Promise.withResolvers<void>();
    const client = await connectToDaemon(sockets(folders.data).app, {
      closed: gone.resolve,
    });
    process.kill(pid, 'SIGTERM');
    await gone.promise;
    client.close();
    await rm(root, { recursive: true, force: true });
  }
});
