import type { Harness } from '@nightwatch/testkit';
import { expect, test } from './app.ts';

async function ready(night: Harness) {
  await night.setUpInbox();
  await night.api.finishSetup();
}

test('make an agent, try it, give it times, and remove it', async ({
  night,
  open,
}) => {
  await ready(night);
  const page = await open();
  await page.getByRole('button', { name: 'Create a new agent' }).click();
  await page
    .getByRole('textbox', { name: 'What should it take care of?' })
    .fill('watch the bike');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('region', { name: 'Watch the bike' }),
  ).toContainText('Asks first');

  night.model.script('Watch the bike', 'It’s $1,180 today.');
  await page.getByRole('button', { name: 'Run it once' }).click();
  await expect(page.getByText('It’s $1,180 today.')).toBeVisible();

  await page.getByRole('tab', { name: 'Instructions' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page
    .getByRole('textbox', { name: 'Instructions' })
    .fill('Watch the bike. Never buy it.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Never buy it.')).toBeVisible();

  await page.getByRole('button', { name: 'Add a time' }).click();
  await page
    .getByRole('combobox', { name: 'How often' })
    .selectOption('Every weekday');
  await page
    .getByRole('combobox', { name: 'Around or exactly' })
    .selectOption('exactly at');
  await page.getByRole('textbox', { name: 'Time' }).fill('09:30');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Every weekday at 9:30 am')).toBeVisible();

  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Remove it' }).click();
  await expect(
    page.getByRole('button', { name: 'Watch the bike' }),
  ).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
    'placeholder',
    'Message Main',
  );
});

test('memory can be read, edited, and corrected by chat', async ({
  night,
  open,
}) => {
  await ready(night);
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Inbox' })
    .click();
  night.model.script(
    'Inbox',
    [{ call: 'save_memory', args: { note: 'Signs as M with family' } }],
    'Noted.',
  );
  await page.getByRole('tab', { name: 'Memory' }).click();
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('I sign as M with family');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Noted.')).toBeVisible();
  await page.getByRole('tab', { name: 'Memory' }).click();
  await expect(page.getByRole('listitem')).toHaveText('Signs as M with family');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Memory' }).fill('Signs as Maya.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Signs as Maya.')).toBeVisible();
});

test('Main hands work to another agent and reports back', async ({
  night,
  open,
}) => {
  await ready(night);
  night.model.script(
    'Main',
    [{ call: 'message_agent', args: { agent: 'inbox', text: 'Who wrote?' } }],
    'Inbox is on it.',
    'Priya wrote.',
  );
  night.model.script('Inbox', 'Priya.');
  const page = await open();
  await page.getByRole('textbox', { name: 'Message' }).fill('Who wrote?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Priya wrote.')).toBeVisible();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Inbox' })
    .click();
  await expect(page.getByText('Main sent a message')).toBeVisible();
});
