import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import {
  accessSync,
  closeSync,
  constants,
  mkdirSync,
  openSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { ServerUnavailable } from './http.ts';
import type { ModelStartup } from './source.ts';

export function findProgram(name: string, ...paths: string[]) {
  const bins = [
    ...(process.env.PATH ?? '')
      .split(delimiter)
      .filter(path => path.startsWith('/')),
    join(homedir(), '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  return [...bins.map(bin => join(bin, name)), ...paths].find(path => {
    try {
      accessSync(path, constants.X_OK);
      return statSync(path).isFile();
    } catch {
      return false;
    }
  });
}

interface LaunchProgram {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

interface LaunchOptions {
  name: string;
  log: string;
  program: () => LaunchProgram | undefined;
  timeout?: number;
}

/** A provider's existing server, or one we can start on the same local address. */
export class ServerLaunch {
  #options: LaunchOptions;
  #child?: ChildProcess;
  #starting?: Promise<void>;
  #shutdown = new AbortController();

  constructor(options: LaunchOptions) {
    this.#options = options;
  }

  get available() {
    return this.#options.program() !== undefined;
  }

  async check<T>(read: () => Promise<T>, start: boolean): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof ServerUnavailable)) throw error;
      if (!start || this.#shutdown.signal.aborted) throw error;
      const program = this.#options.program();
      if (!program) throw error;
      await (this.#starting ??= this.#start(program, read).finally(() => {
        this.#starting = undefined;
      }));
      return read();
    }
  }

  async #start(program: LaunchProgram, read: () => Promise<unknown>) {
    try {
      await read();
      return;
    } catch (error) {
      if (!(error instanceof ServerUnavailable)) throw error;
    }
    const { name, log, timeout = 30_000 } = this.#options;
    await this.#stopChild();
    this.#shutdown.signal.throwIfAborted();
    const life = { failed: false };
    mkdirSync(dirname(log), { recursive: true, mode: 0o700 });
    const fd = openSync(log, 'w', 0o600);
    try {
      this.#child = spawn(program.command, program.args, {
        stdio: ['ignore', fd, fd],
        env: { ...process.env, ...program.env },
      });
    } finally {
      closeSync(fd);
    }
    const child = this.#child;
    const ended = () => {
      if (this.#child === child) this.#child = undefined;
    };
    child.once('error', () => {
      life.failed = true;
      ended();
    });
    child.once('exit', (code, signal) => {
      life.failed = code !== 0 || signal !== null;
      ended();
    });

    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      this.#shutdown.signal.throwIfAborted();
      try {
        await read();
        return;
      } catch (error) {
        if (!(error instanceof ServerUnavailable)) throw error;
        if (life.failed) break;
        await pause(200, undefined, { signal: this.#shutdown.signal });
      }
    }
    await this.#stopChild();
    throw new Error(`${name} didn’t start. See ${log} for details.`);
  }

  async #stopChild() {
    const child = this.#child;
    if (!child) return;
    const gone = once(child, 'close').catch(() => undefined);
    const waiting = new AbortController();
    child.kill();
    void pause(3000, undefined, { signal: waiting.signal }).then(
      () => child.kill('SIGKILL'),
      () => undefined,
    );
    await gone;
    waiting.abort();
  }

  async close() {
    this.#shutdown.abort(new Error(`${this.#options.name} was switched off.`));
    await this.#stopChild();
    await this.#starting?.catch(() => undefined);
  }
}

/** Discovery stays passive. Opening a model or requesting a reply can start its server. */
export function modelConnection<T>(
  url: string,
  installed: () => Promise<T[]>,
  launcher?: ServerLaunch,
) {
  const read = (start = false) =>
    launcher ? launcher.check(installed, start) : installed();
  return {
    open: (startup?: ModelStartup) =>
      read(startup?.manual || (startup?.automatic() ?? true)),
    async list() {
      try {
        return { models: await read(), canStart: false };
      } catch (error) {
        return {
          models: null,
          canStart: error instanceof ServerUnavailable && !!launcher?.available,
        };
      }
    },
    start: launcher
      ? async () => {
          await read(true);
        }
      : undefined,
    address:
      (
        startup: ModelStartup | undefined,
        stillThere: (model: T) => boolean,
        missing: string,
      ) =>
      async () => {
        if (
          launcher &&
          !(await read(startup?.automatic() ?? true)).some(stillThere)
        )
          throw new Error(missing);
        return { url, key: 'local' };
      },
  };
}
