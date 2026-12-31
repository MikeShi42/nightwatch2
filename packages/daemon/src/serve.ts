import { mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beside } from './beside.ts';
import { systemClock } from './clock.ts';
import { createDaemon, type DaemonOptions } from './daemon.ts';
import { signInToGoogle, signOutOfGoogle } from './google.ts';
import { calendula } from './calendula.ts';
import { himalaya } from './himalaya.ts';
import { realModels } from './models/index.ts';
import { llamaProgram } from './models/llama.ts';
import { sockets } from './paths.ts';
import { listen } from './socket.ts';
import { macSystem } from './system.ts';
import { HiddenBrowser } from './web/browser.ts';
import { keychain } from './keychain.ts';
import { knownServers } from './known-servers.ts';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export const realParts = (
  data: string,
): Omit<DaemonOptions, 'home' | 'data'> => ({
  clock: systemClock,
  // A folder of its own is a trial run, and must not start at login.
  system: process.env.NIGHTWATCH_DATA
    ? { ...macSystem, startAtLogin: () => undefined }
    : macSystem,
  web: new HiddenBrowser({
    clock: systemClock,
    program: process.execPath,
    script:
      beside('browser.cjs', 'packages/app/dist/browser.cjs') ?? 'browser.cjs',
    folder: join(data, 'browser'),
  }),
  search: { secrets: keychain('nightwatch:search') },
  servers: {
    known: knownServers,
    secrets: keychain('nightwatch:server'),
    openPage: url => exec('open', [url]),
  },
  models: realModels({ data, program: llamaProgram() }),
  gmail: {
    signIn: (address, signal) =>
      signInToGoogle('gmail', address, join(data, 'google'), signal),
    signOut: ({ address }) => signOutOfGoogle('gmail', address),
    client: account => himalaya(account),
  },
  calendar: {
    signIn: (address, signal) =>
      signInToGoogle('calendar', address, join(data, 'google'), signal),
    signOut: ({ address }) => signOutOfGoogle('calendar', address),
    client: account => calendula(account),
  },
});

/** Runs until the process is asked to stop. */
export async function serve(options: DaemonOptions) {
  const paths = sockets(options.data);
  const release = holdFolder(options.data);
  if (!release) return undefined;
  const daemon = await createDaemon(options);
  const app = await listen({ path: paths.app, daemon, full: true });
  const inspect = await listen({ path: paths.inspect, daemon, full: false });
  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= (async () => {
      await Promise.all([app.close(), inspect.close()]);
      await daemon.close();
      release();
    })());
  return { daemon, stop };
}

/**
 * Two daemons must never share a folder, even when started at the same moment.
 * SQLite's file lock settles it, and macOS drops the lock if we crash.
 */
function holdFolder(data: string): (() => void) | undefined {
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const lock = new DatabaseSync(join(data, 'lock.sqlite'));
  try {
    lock.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE');
  } catch {
    lock.close();
    return undefined;
  }
  return () => {
    lock.close();
  };
}
