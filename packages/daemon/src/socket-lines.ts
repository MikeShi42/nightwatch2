import type { Socket } from 'node:net';

/** More than any real message, so a broken peer can't fill memory. */
const LONGEST = 64 * 1024 * 1024;

export function readLines(socket: Socket, each: (line: string) => void) {
  let waiting = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    waiting += chunk;
    const lines = waiting.split('\n');
    waiting = lines.pop() ?? '';
    for (const line of lines) if (line) each(line);
    if (waiting.length > LONGEST) socket.destroy();
  });
}
