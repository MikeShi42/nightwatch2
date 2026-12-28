import { expect, test } from '@playwright/test';
import { connectToDaemon } from '@nightwatch/daemon/client';
import { sockets } from '@nightwatch/daemon/paths';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

    // An app from another build brings its own.
    const file = join(folders.data, 'daemon.json');
    const read = async () =>
      JSON.parse(await readFile(file, 'utf8')) as { pid: number };
    const { pid: old } = await read();
    await writeFile(file, JSON.stringify({ pid: old, build: 'older' }));
    const updated = await openApp(folders);
    await expect(updated.page.getByRole('heading')).toHaveText(
      'Where should your agents think?',
    );
    await updated.close();
    expect((await read()).pid).not.toBe(old);
    // And the next time it is the same one, so it stays.
    const { pid: latest } = await read();
    const again = await openApp(folders);
    await expect(again.page.getByRole('heading')).toBeVisible();
    await again.close();
    expect((await read()).pid).toBe(latest);
  } finally {
    const { pid } = JSON.parse(
      await readFile(join(folders.data, 'daemon.json'), 'utf8'),
    ) as { pid: number };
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
