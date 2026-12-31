import type { Harness } from '@nightwatch/testkit';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { promisify } from 'node:util';

const root = join(import.meta.dirname, '..');

/** The app shows its last build, which may be older than the source. */
export async function buildApp() {
  console.log('Building the app…');
  await promisify(execFile)(
    process.execPath,
    [join(root, 'scripts/build.mjs')],
    { cwd: root },
  );
}

/**
 * Shows a workspace in the real app until its window closes. The harness must
 * be serving, so the app joins it and never starts a daemon with real accounts.
 */
export async function openInApp(h: Harness, name: string, agent = 'main') {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NIGHTWATCH_HOME: h.options.home,
    NIGHTWATCH_DATA: h.data,
    NIGHTWATCH_EVAL: name,
    NIGHTWATCH_EVAL_AGENT: agent,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = spawn(
    process.execPath,
    [join(root, 'packages/app/dist/main.cjs')],
    { env, stdio: 'ignore' },
  );
  // The app must go first: without the harness it would start a real daemon.
  const stop = () => void app.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // Follow-ups to an approval wait on the clock, which is otherwise still.
  let last = performance.now();
  const ticking = setInterval(() => {
    const now = performance.now();
    h.clock.advance(now - last);
    last = now;
  }, 1000);
  console.log(
    'Opened in Nightwatch, in a window marked “Eval”. Close it to finish.',
  );
  try {
    await once(app, 'exit');
  } finally {
    clearInterval(ticking);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
