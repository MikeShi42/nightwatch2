import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { folders } from './paths.ts';
import { realParts, serve } from './serve.ts';

const { home, data } = folders();
const running = await serve({ home, data, ...realParts(data) });
if (!running) {
  console.log('Nightwatch is already running.');
  process.exit(0);
}
// So the app, or a person, can stop exactly this process.
writeFileSync(
  join(data, 'daemon.json'),
  JSON.stringify({ pid: process.pid, build: process.env.NIGHTWATCH_BUILD }),
  { mode: 0o600 },
);
console.log(`Nightwatch is running. Files: ${home}`);
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    void running.stop().finally(() => process.exit(0));
  });
