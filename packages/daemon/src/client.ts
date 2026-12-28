import type {
  ApiInput,
  ApiMethod,
  ApiOutput,
  DaemonEvent,
} from '@nightwatch/shared';
import { connect } from 'node:net';
import { readLines } from './socket-lines.ts';

export interface DaemonClient {
  call: <M extends ApiMethod>(
    method: M,
    ...input: ApiInput<M> extends undefined ? [] : [ApiInput<M>]
  ) => Promise<ApiOutput<M>>;
  close: () => void;
}

/** Connects to a running daemon. Rejects at once when there is none. */
export function connectToDaemon(
  path: string,
  on: { event?: (event: DaemonEvent) => void; closed?: () => void } = {},
): Promise<DaemonClient> {
  return new Promise((resolve, reject) => {
    const socket = connect(path);
    const waiting = new Map<
      number,
      { resolve: (value: never) => void; reject: (error: Error) => void }
    >();
    let next = 1;
    // A connection that never opened can't be lost.
    let connected = false;
    socket.once('error', reject);
    socket.once('close', () => {
      for (const call of waiting.values())
        call.reject(new Error('Nightwatch stopped before it answered.'));
      waiting.clear();
      if (connected) on.closed?.();
    });
    readLines(socket, line => {
      const message = JSON.parse(line) as {
        id?: number;
        result?: never;
        error?: string;
        event?: DaemonEvent;
      };
      if (message.event) on.event?.(message.event);
      const call = message.id && waiting.get(message.id);
      if (!call || !message.id) return;
      waiting.delete(message.id);
      if (message.error === undefined) call.resolve(message.result as never);
      else call.reject(new Error(message.error));
    });
    socket.once('connect', () => {
      connected = true;
      socket.on('error', () => undefined);
      resolve({
        call: (method, ...input) =>
          new Promise((done, failed) => {
            if (socket.destroyed) {
              failed(new Error('Nightwatch isn’t running.'));
              return;
            }
            const id = next++;
            waiting.set(id, { resolve: done, reject: failed });
            socket.write(
              `${JSON.stringify({ id, method, input: input[0] })}\n`,
            );
          }),
        close: () => socket.destroy(),
      });
    });
  });
}
