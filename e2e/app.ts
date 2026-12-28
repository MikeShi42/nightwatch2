import { startHarness, type Harness } from '@nightwatch/testkit';
import {
  test as base,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

export interface App {
  page: Page;
  close(): Promise<void>;
}

const main = new URL('../packages/app/dist/main.cjs', import.meta.url).pathname;

export async function openApp(folders: {
  home: string;
  data: string;
}): Promise<App> {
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
      main,
    ],
    env: {
      ...env,
      NIGHTWATCH_HOME: folders.home,
      NIGHTWATCH_DATA: folders.data,
      TZ: 'America/Los_Angeles',
      LANG: 'en_US.UTF-8',
    },
  });
  const page = await app.firstWindow();
  return { page, close: () => app.close() };
}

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

export { expect } from '@playwright/test';
