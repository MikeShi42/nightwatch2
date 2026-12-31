import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDaemon,
  knownServers,
  serve,
  type Daemon,
  type DaemonOptions,
  type KnownServer,
} from '@nightwatch/daemon';
import type { AppState, HeldAction } from '@nightwatch/shared';
import { FakeCalendar } from './calendar.ts';
import { FakeClock } from './clock.ts';
import { FakeMailbox, type FakeMessage } from './mail.ts';
import { ScriptedModel } from './model.ts';
import { FakeSystem } from './system.ts';
import { FakeWeb } from './web.ts';

export const inbox: FakeMessage[] = [
  {
    id: '1',
    from: { name: 'Priya Raman', email: 'priya@fernhill.example' },
    subject: 'Design review',
    text: 'Does Thursday at 2:00 work for you?',
    date: '2026-12-28T16:00:00Z',
  },
  {
    id: '2',
    from: { name: 'Figma', email: 'digest@figma.example' },
    subject: 'Your weekly digest',
    text: '4 files were updated in your team this week.',
    date: '2026-12-28T15:00:00Z',
  },
  {
    id: '3',
    from: { name: 'ParcelLine', email: 'no-reply@parcel.example' },
    subject: 'Delivered: your package',
    text: 'Left at the front door at 2:14 pm.',
    date: '2026-12-28T14:00:00Z',
  },
];

/** A whole daemon in a private folder, with nothing real behind it. */
export async function startHarness({
  start = '2026-12-28T10:00:00-08:00',
  serve: serving = false,
}: { start?: string; serve?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'nw-'));
  const clock = new FakeClock(start);
  const model = new ScriptedModel();
  const system = new FakeSystem();
  const mail = new FakeMailbox(inbox, ['priya@fernhill.example']);
  const calendar = new FakeCalendar();
  const web = new FakeWeb();
  /** What is in the Keychain. */
  const secrets = new Map<string, string>();
  /** Sign-in pages shown to the user. */
  const shown: string[] = [];
  /** The built-in servers on offer. Tests can add their own. */
  const known: KnownServer[] = [...knownServers];
  const options: DaemonOptions = {
    home: join(root, 'home'),
    data: join(root, 'data'),
    clock,
    system,
    models: model,
    web,
    servers: {
      known,
      secrets: {
        read: name => Promise.resolve(secrets.get(name)),
        write(name, value) {
          if (value === undefined) secrets.delete(name);
          else secrets.set(name, value);
          return Promise.resolve();
        },
      },
      openPage(url) {
        shown.push(url);
        return Promise.resolve();
      },
    },
    gmail: {
      signIn: address =>
        Promise.resolve({ address, account: 'gmail', configPath: 'none' }),
      signOut: () => Promise.resolve(),
      client: () => mail,
    },
    calendar: {
      signIn: address =>
        Promise.resolve({ address, account: 'calendar', configPath: 'none' }),
      signOut: () => Promise.resolve(),
      client: () => calendar,
    },
  };
  let stop = () => daemon.close();
  const open = async () => {
    if (!serving) return createDaemon(options);
    const served = await serve(options);
    if (!served) throw new Error('Another daemon is running.');
    stop = served.stop;
    return served.daemon;
  };
  let daemon: Daemon = await open();
  const harness = {
    root,
    data: options.data,
    options,
    clock,
    model,
    system,
    mail,
    calendar,
    web,
    secrets,
    shown,
    known,
    get daemon() {
      return daemon;
    },
    get api() {
      return daemon.api;
    },
    async restart() {
      await stop();
      daemon = await open();
    },
    /** Resolves once the state matches, and never by waiting a set time. */
    until(matches: (state: AppState) => boolean) {
      return daemon.until(matches);
    },
    async pending(): Promise<HeldAction[]> {
      await daemon.idle();
      return daemon.api.state().held.filter(h => h.status === 'pending');
    },
    /** Setup, up to the point where Mailroom exists. */
    async setUpInbox() {
      await daemon.api.chooseModel({ provider: 'ollama', id: 'test-model' });
      await daemon.api.chooseJob({ job: 'inbox' });
      await daemon.api.connect({
        account: 'gmail',
        address: 'maya@fernhill.example',
      });
      await harness.until(state => state.gmail !== null);
      await daemon.api.createFirstAgent({ details: '' });
    },
    async connectCalendar() {
      await daemon.api.connect({
        account: 'calendar',
        address: 'maya@fernhill.example',
      });
      await harness.until(state => state.calendar !== null);
    },
    async [Symbol.asyncDispose]() {
      await stop();
      // A helper that is just closing may still be writing.
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    },
  };
  return harness;
}
export type Harness = Awaited<ReturnType<typeof startHarness>>;
