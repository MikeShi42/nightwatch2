import { AppMethods, type DaemonEvent } from '@nightwatch/shared';
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { dirname } from 'node:path';
import * as v from 'valibot';
import type { Daemon } from './daemon.ts';
import { readLines } from './socket-lines.ts';

/** What other tools on this Mac may do: look, and nothing else. */
const readOnly = ['state', 'conversation', 'agent'] as const;
const RequestSchema = v.object({
  id: v.number(),
  method: v.string(),
  input: v.optional(v.unknown()),
});

/**
 * One line of JSON per message, over a socket only this user can open.
 */
export async function listen(options: {
  path: string;
  daemon: Daemon;
  /** Off for the inspection socket. */
  full: boolean;
}): Promise<{ close(): Promise<void> }> {
  const { path, daemon, full } = options;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rmSync(path, { force: true });
  const allowed = new Set<string>(full ? Object.keys(AppMethods) : readOnly);
  const open = new Set<Socket>();
  const server: Server = createServer(socket => {
    open.add(socket);
    const write = (value: unknown) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(value)}\n`);
    };
    const unsubscribe = full
      ? daemon.subscribe((event: DaemonEvent) => {
          write({ event });
        })
      : undefined;
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      open.delete(socket);
      unsubscribe?.();
    });
    readLines(socket, line => {
      void answer(line).then(write);
    });
  });

  async function answer(line: string) {
    let id = 0;
    try {
      const request = v.parse(RequestSchema, JSON.parse(line));
      id = request.id;
      if (!allowed.has(request.method))
        throw new Error(`${request.method} isn’t available here.`);
      const method = request.method as keyof typeof AppMethods;
      const input = v.parse(AppMethods[method], request.input);
      const call = daemon.api[method] as (input: unknown) => unknown;
      return { id, result: (await call(input)) ?? null };
    } catch (error) {
      return {
        id,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, resolve);
  });
  chmodSync(path, 0o600);
  return {
    close: () =>
      new Promise(resolve => {
        for (const socket of open) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
