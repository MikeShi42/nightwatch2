import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

const shots = process.env.SCREENS;

test.beforeEach(async ({ night }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
});

const parts = (page: Page) => {
  const dialog = page.getByRole('dialog', { name: 'Search Nightwatch' });
  return {
    dialog,
    search: dialog.getByRole('combobox', { name: 'Search' }),
    option: (name: string | RegExp) => dialog.getByRole('option', { name }),
    picked: dialog.getByRole('option', { selected: true }),
  };
};

/** The shortcut only works once the app is there to hear it. */
async function started(open: () => Promise<Page>) {
  const page = await open();
  await expect(page.getByRole('navigation', { name: 'Agents' })).toBeVisible();
  return page;
}

async function pick(page: Page, words: string, name: string | RegExp) {
  const { search, picked, dialog } = parts(page);
  await page.keyboard.press('Meta+k');
  await search.fill(words);
  await expect(picked).toHaveAccessibleName(name);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
}

test('Command-K switches agents from the keyboard and gives focus back', async ({
  open,
}) => {
  const page = await started(open);
  const { dialog, search, option, picked } = parts(page);
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('A draft');

  await page.keyboard.press('Meta+k');
  await expect(search).toBeFocused();
  await expect(picked).toHaveAccessibleName('Main');
  if (shots) await page.screenshot({ path: `${shots}/palette-1-open.png` });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('A draft');

  // The same keys close it.
  await page.keyboard.press('Meta+k');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Meta+k');
  await expect(dialog).toBeHidden();

  await page.keyboard.press('Meta+k');
  await page.keyboard.press('ArrowDown');
  await expect(option('Mailroom')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(option('Connections')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(message).toHaveAttribute('placeholder', 'Message Mailroom');
  await expect(message).toBeFocused();
});

test('finds agent settings, app settings, and single controls', async ({
  open,
}) => {
  const page = await started(open);
  await pick(page, 'mailroom perm', 'Mailroom Permissions');
  const permissions = page.getByRole('tab', { name: 'Permissions' });
  await expect(permissions).toHaveAttribute('aria-selected', 'true');
  await expect(permissions).toBeFocused();

  await pick(page, 'usage', 'Usage');
  await expect(page.getByRole('tab', { name: 'Usage' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeFocused();

  for (const [name, role] of [
    ['Start local model servers automatically', 'switch'],
    ['Cloud model search', 'combobox'],
    ['Local model search', 'combobox'],
    ['Start after your Mac is idle for', 'combobox'],
    ['Only when plugged in', 'switch'],
    ['Keep your Mac awake while agents work', 'switch'],
    ['Start when you log in', 'switch'],
  ] as const) {
    await pick(page, name.toLowerCase(), name);
    await expect(page.getByRole(role, { name })).toBeFocused();
  }

  await pick(page, 'web search', 'Connections');
  await expect(
    page.getByRole('group', { name: 'Web', exact: true }),
  ).toBeVisible();
  await pick(page, 'gmail', 'Connections');
  await expect(
    page.getByRole('button', { name: 'Connections', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
});

test('finds a message far up in a chat and goes to it', async ({
  night,
  open,
}) => {
  night.model.script(
    'Mailroom',
    'The fence quote came to $1,180.',
    ...Array.from({ length: 12 }, (_, i) => `Update ${i}\n\nMore.\n\nMore.`),
  );
  for (let i = 0; i < 13; i++) {
    await night.api.send({ agentId: 'inbox', text: `Question ${i}` });
    await night.daemon.idle();
  }
  const page = await started(open);
  const { dialog, search, option } = parts(page);
  await page.keyboard.press('Meta+k');
  await search.fill('fence quote');
  await expect(option(/Mailroom.*fence quote came to/)).toBeVisible();
  await expect(dialog.locator('mark')).toHaveText('fence quote');
  if (shots) await page.screenshot({ path: `${shots}/palette-2-message.png` });
  await page.keyboard.press('Enter');
  const said = page.getByText('The fence quote came to $1,180.');
  await expect(said).toBeInViewport();

  // From the end of the same chat, it goes back up.
  await page
    .getByRole('tabpanel')
    .evaluate(at => at.scrollTo(0, at.scrollHeight));
  await expect(said).not.toBeInViewport();
  await page.keyboard.press('Meta+k');
  await search.fill('fence quote');
  await option(/fence quote came to/).click();
  await expect(said).toBeInViewport();

  await page.keyboard.press('Meta+k');
  await search.fill('zebra');
  await expect(dialog.getByRole('status')).toHaveText('No matches');
});

test('opens the updates a found message is folded into', async ({
  night,
  open,
}) => {
  night.system.idle = 3600;
  for (const [day, said] of [
    [28, 'Your electric bill is due.\n\nThe fence quote came to $1,180.'],
    [29, 'Priya moved the design review.'],
  ] as const) {
    night.model.script('Mailroom', [{ call: 'list_new_email' }], said);
    night.clock.sleepUntil(`2026-12-${day}T22:01:00-08:00`);
    night.clock.advance(60_000);
    await night.daemon.idle();
  }
  const page = await started(open);
  await pick(page, 'fence quote', /fence quote came to/);
  await expect(page.getByRole('region', { name: '2 updates' })).toContainText(
    'The fence quote came to $1,180.',
  );
});

test('finds words inside a report and brings the report into view', async ({
  night,
  open,
}) => {
  night.model.script(
    'Mailroom',
    [
      {
        call: 'show_page',
        args: {
          name: 'December report',
          headline: 'You’re $96 ahead so far',
          parts: ['Four delivery orders came to $148.'],
        },
      },
    ],
    'Here it is.',
    ...Array.from({ length: 12 }, (_, i) => `Update ${i}\n\nMore.\n\nMore.`),
  );
  for (let i = 0; i < 13; i++) {
    await night.api.send({ agentId: 'inbox', text: `Question ${i}` });
    await night.daemon.idle();
  }
  const page = await started(open);
  const { search, option } = parts(page);
  await page.keyboard.press('Meta+k');
  await search.fill('delivery orders');
  await expect(
    option(/Mailroom, You’re \$96 ahead so far, .*delivery orders/),
  ).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/palette-3-report.png` });
  await page.keyboard.press('Enter');
  const report = page.getByRole('region', { name: 'You’re $96 ahead so far' });
  await expect(report.getByText('Four delivery orders')).toBeVisible();
  await expect(report).toBeInViewport({ ratio: 1 });
});
