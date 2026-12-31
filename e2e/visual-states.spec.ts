import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

const folder = process.env.SCREENS;
test.skip(!folder, 'Set SCREENS to a folder to take pictures.');

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({
    path: `${folder}/${name}.png`,
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
  });
}

test('onboarding controls at rest, hovered, pressed and keyboard focused', async ({
  open,
}) => {
  const page = await open();
  const action = page.getByRole('button', { name: 'Download Big model' });
  await expect(action).toBeEnabled();
  await expect(page.getByRole('radio', { name: /Huge model/ })).toBeDisabled();
  const selected = page.getByRole('button', { name: /^Download a model/ });
  const selectedText = await selected.evaluate(
    button => getComputedStyle(button).color,
  );
  await expect(
    selected.getByText('Download a model', { exact: true }),
  ).toHaveCSS('color', selectedText);
  await page.mouse.move(1, 1);
  await shot(page, 'states-01-rest');
  await action.hover();
  await expect(
    page.locator('button:hover').filter({ hasText: 'Download Big model' }),
  ).toHaveCount(1);
  await shot(page, 'states-02-hover');
  await page.mouse.down();
  try {
    await expect(
      page.locator('button:active').filter({ hasText: 'Download Big model' }),
    ).toHaveCount(1);
    await shot(page, 'states-03-pressed');
  } finally {
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
  await page.keyboard.press('Tab');
  await action.focus();
  await expect(
    page
      .locator('button:focus-visible')
      .filter({ hasText: 'Download Big model' }),
  ).toHaveCount(1);
  await shot(page, 'states-04-focus');
});

test('agent report renders a built-in table', async ({ night, open }) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script('Main', [
    {
      call: 'show_page',
      args: {
        name: 'Spending report',
        headline: 'You’re $96 ahead so far',
        summary: 'Through December 26.',
        parts: [
          `## By category

| Category | Spent | Plan |
|---|---:|---:|
| Dining | $539 | $327 |
| Groceries | $612 | $650 |
| Home | $241 | $300 |

- **Dining** went over
- See [the bank](https://bank.example/)`,
          'Four delivery orders came to $148.',
        ],
      },
    },
  ]);
  const page = await open();
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('Show my spending.');
  await page.keyboard.press('Enter');
  const table = page.frameLocator('iframe').getByRole('table');
  await expect(
    table.getByRole('columnheader', { name: 'Category' }),
  ).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Groceries' })).toBeVisible();
  // The frame can't open anything, so an address in the text isn't a link.
  await expect(page.frameLocator('iframe').getByText('the bank')).toBeVisible();
  await expect(page.frameLocator('iframe').getByRole('link')).toHaveCount(0);
  await page.mouse.move(1, 1);
  await shot(page, 'agent-report-table');
  await table.screenshot({
    path: `${folder}/agent-report-table-detail.png`,
    animations: 'disabled',
    scale: 'css',
  });
});

test('the effort popup and focused Settings search match the desktop controls', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.signedIn.add('chatgpt');
  await night.api.chooseModel({
    provider: 'chatgpt',
    id: 'gpt-6.2-sol',
    effort: 'high',
  });

  const page = await open();
  const trigger = page.getByRole('button', { name: 'Reasoning effort, High' });
  await trigger.click();
  const menu = page.getByRole('group', { name: 'Reasoning effort' });
  await expect(menu.getByRole('button', { name: 'High' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await menu.getByRole('button', { name: 'Low' }).hover();
  await shot(page, 'states-05-effort');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search models' });
  await search.press('Tab');
  await search.focus();
  await search.fill('sol');
  await expect(page.getByRole('radio', { name: /Sol/ })).toBeVisible();
  await shot(page, 'states-06-settings-search');
});
