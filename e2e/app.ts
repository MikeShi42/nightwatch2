import { startHarness, type Harness } from '@nightwatch/testkit';
import {
  test as base,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export interface App {
  electron: ElectronApplication;
  page: Page;
  close(): Promise<void>;
}

const packaged = process.env.NIGHTWATCH_APP;
/** What is being tested: a packaged app, or the last build. */
export const shipped = packaged
  ? {
      program: join(packaged, 'Contents/MacOS/Nightwatch'),
      files: join(packaged, 'Contents/Resources/app'),
    }
  : {
      program: createRequire(import.meta.url)('electron') as string,
      files: new URL('../packages/app/dist', import.meta.url).pathname,
    };

export async function openApp(
  folders: { home: string; data: string },
  extraEnv: Record<string, string> = {},
): Promise<App> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'ELECTRON_RUN_AS_NODE',
    ),
  );
  const app: ElectronApplication = await electron.launch({
    // macOS pauses drawing in covered windows, and tests cover each other's.
    args: [
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      ...(packaged ? [] : [join(shipped.files, 'main.cjs')]),
    ],
    executablePath: shipped.program,
    env: {
      ...env,
      // SHOW=1 lets you watch.
      NIGHTWATCH_HIDDEN: process.env.SHOW ? '0' : '1',
      NIGHTWATCH_HOME: folders.home,
      NIGHTWATCH_DATA: folders.data,
      TZ: 'America/Los_Angeles',
      LANG: 'en_US.UTF-8',
      ...extraEnv,
    },
  });
  const page = await app.firstWindow();
  return { electron: app, page, close: () => app.close() };
}

/** In a narrow window the list is behind a button. */
export const showList = (page: Page) =>
  page
    .locator('.page-head')
    .getByRole('button', { name: /needs? you$|^Show list$/ })
    .click();

/** What the user has answered is folded at the end of the list. */
export const showHandled = (page: Page) =>
  page.getByRole('button', { name: /^Handled, / }).click();

/**
 * The real app and the real daemon. Only the model, the mailbox, the clock and
 * the Mac's own state are stand-ins, and they live in the test.
 */
export const test = base.extend<{ night: Harness; open: () => Promise<Page> }>({
  // eslint-disable-next-line no-empty-pattern
  night: async ({}, use) => {
    await using harness = await startHarness({ serve: true });
    await use(harness);
  },
  open: async ({ night }, use) => {
    const apps: App[] = [];
    await use(async () => {
      const app = await openApp(night.options);
      apps.push(app);
      return app.page;
    });
    for (const app of apps) await app.close();
  },
});

/** Opens one page of an agent's settings. */
export async function agentSettings(
  page: Page,
  name: 'General' | 'Instructions' | 'Skills' | 'Permissions' | 'Memory',
) {
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('tab', { name }).click();
}

export { expect } from '@playwright/test';
