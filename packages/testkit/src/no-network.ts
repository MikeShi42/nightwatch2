import { Socket } from 'node:net';

// Tests may talk to this machine only. Anything else is a bug in the test.
type Connect = (this: Socket, ...args: unknown[]) => Socket;
const connect = Reflect.get(Socket.prototype, 'connect') as Connect;
const local = new Set(['localhost', '127.0.0.1', '::1', undefined]);

Reflect.set(Socket.prototype, 'connect', function (this: Socket, ...args) {
  const first: unknown = Array.isArray(args[0]) ? args[0][0] : args[0];
  const target =
    typeof first === 'object' && first !== null
      ? (first as { host?: string; path?: string })
      : typeof first === 'number'
        ? { host: args[1] as string | undefined }
        : { path: String(first) };
  if (!target.path && !local.has(target.host))
    throw new Error(`Tests can't reach the network: ${String(target.host)}`);
  return connect.apply(this, args);
} satisfies Connect);
