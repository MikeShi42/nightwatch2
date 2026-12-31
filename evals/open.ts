import type { Harness } from '@nightwatch/testkit';
import { _electron as electron } from '@playwright/test';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { promisify } from 'node:util';

const root = join(import.meta.dirname, '..');
const program = join(root, 'packages/app/dist/main.cjs');

const appEnv = (h: Harness, name: string, agent: string) => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'ELECTRON_RUN_AS_NODE',
    ),
  ),
  NIGHTWATCH_HOME: h.options.home,
  NIGHTWATCH_DATA: h.data,
  NIGHTWATCH_EVAL: name,
  NIGHTWATCH_EVAL_AGENT: agent,
});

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
  const app = spawn(process.execPath, [program], {
    env: appEnv(h, name, agent),
    stdio: 'ignore',
  });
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

/** Saves a picture of the agent's chat, without showing a window. */
export async function pictureOf(
  h: Harness,
  name: string,
  agent: string,
  path: string,
) {
  const app = await electron.launch({
    // macOS pauses drawing in windows nobody can see.
    args: [
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      program,
    ],
    executablePath: process.execPath,
    env: { ...appEnv(h, name, agent), NIGHTWATCH_HIDDEN: '1' },
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('tab', { name: 'Settings' }).waitFor();
    await page.screenshot({ path });
  } finally {
    await app.close();
  }
}
