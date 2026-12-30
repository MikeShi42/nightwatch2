import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { dirname } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export interface ServerProgram {
  /** What the user knows it as, for messages. */
  label: string;
  command: string;
  args: (port: number) => string[];
  /** The variable the program reads its key from, so it's never in `ps`. */
  keyVariable: string;
  /** Answers 200 once the model is loaded. */
  readyPath: string;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/**
 * One model program that Nightwatch starts itself. It gets a key of its own,
 * so nothing else on this Mac can use it or read along.
 */
export class ModelServer {
  #program: ServerProgram;
  #pidFile: string;
  #log: string;
  #child: ChildProcess | undefined;
  #starting: Promise<{ url: string; key: string }> | undefined;
  #stopped = false;

  constructor(program: ServerProgram, files: { pid: string; log: string }) {
    this.#program = program;
    this.#pidFile = files.pid;
    this.#log = files.log;
  }

  get running() {
    return this.#child !== undefined;
  }

  /** Where it listens. Starts it if needed and allowed. */
  address(start = true): Promise<{ url: string; key: string }> {
    if (this.#stopped)
      return Promise.reject(new Error('The model was switched off.'));
    if (!start && !this.#starting)
      return Promise.reject(
        new Error(
          `${this.#program.label} isn’t running. Select the model in Settings to start it.`,
        ),
      );
    if (this.#starting) return this.#starting;
    const starting = this.#start();
    this.#starting = starting;
    void starting.catch(() => {
      if (this.#starting === starting) this.#starting = undefined;
    });
    return starting;
  }

  async #start() {
    await stopLeftover(this.#pidFile);
    const { label, command, args, keyVariable, readyPath } = this.#program;
    const port = await freePort();
    if (this.#stopped) throw new Error('The model was switched off.');
    const key = randomBytes(24).toString('hex');
    mkdirSync(dirname(this.#log), { recursive: true, mode: 0o700 });
    // Only the latest start is worth keeping.
    const log = openSync(this.#log, 'w', 0o600);
    const child = spawn(command, args(port), {
      stdio: ['ignore', log, log],
      env: { ...process.env, [keyVariable]: key },
    });
    closeSync(log);
    this.#child = child;
    // An object, so the loop below sees it change.
    const life = { ended: false };
    const end = () => {
      life.ended = true;
      if (this.#child !== child) return;
      this.#child = undefined;
      this.#starting = undefined;
    };
    child.once('error', end);
    child.once('exit', end);
    if (child.pid)
      writeFileSync(
        this.#pidFile,
        JSON.stringify({ pid: child.pid, command }),
        { mode: 0o600 },
      );
    const url = `http://127.0.0.1:${port}`;
    const deadline = performance.now() + 300_000;
    while (!life.ended && performance.now() < deadline) {
      const ready = await fetch(`${url}${readyPath}`, {
        signal: AbortSignal.timeout(2000),
      }).catch(() => undefined);
      if (ready?.ok) return { url, key };
      await pause(150);
    }
    child.kill();
    throw new Error(
      `${label} didn’t start. There may not be enough free memory. Close some apps, or pick a smaller model.`,
    );
  }

  async stop() {
    this.#stopped = true;
    const child = this.#child;
    if (!child) return;
    const gone = once(child, 'exit');
    child.kill();
    const waited = new AbortController();
    void pause(5000, undefined, { signal: waited.signal }).then(
      () => child.kill('SIGKILL'),
      () => undefined,
    );
    await gone.catch(() => undefined);
    waited.abort();
    rmSync(this.#pidFile, { force: true });
  }
}

/** After a crash of ours, its model may still be holding gigabytes. */
async function stopLeftover(pidFile: string) {
  let left: { pid: number; command: string };
  try {
    left = JSON.parse(readFileSync(pidFile, 'utf8')) as typeof left;
  } catch {
    return;
  }
  rmSync(pidFile, { force: true });
  // The number may belong to some other program by now, so check who it is.
  const { stdout } = await exec('ps', [
    ...['-o', 'ppid=,command=', '-p', String(left.pid)],
  ]).catch(() => ({ stdout: '' }));
  const [, parent, command = ''] = /^\s*(\d+)\s+(.*)$/s.exec(stdout) ?? [];
  if (parent === '1' && command.startsWith(left.command))
    process.kill(left.pid);
}
