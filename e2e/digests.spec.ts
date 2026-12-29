import type { Harness } from '@nightwatch/testkit';
import { expect, test } from './app.ts';

const shots = process.env.SCREENS;

const nights: [string, string, string][] = [
  [
    '2026-12-28T22:01:00-08:00',
    'Your electric bill is due Friday, $84. Nothing else needs you.',
    '',
  ],
  [
    '2026-12-29T22:01:00-08:00',
    'Priya moved the design review to Thursday at 2:00.',
    'Your $84 electric bill is due Friday. The design review is now Thursday at 2:00.',
  ],
  [
    '2026-12-30T22:01:00-08:00',
    'Your parcel arrived. The electric bill was paid.',
    'The design review is now Thursday at 2:00. Your parcel arrived, and the electric bill is paid.',
  ],
];

async function awayFor(night: Harness, summaries: boolean) {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.system.idle = 3600;
  for (const [at, said, summary] of nights) {
    night.model.script('Mailroom', [{ call: 'list_new_email' }], said);
    if (summary)
      night.model.script('a summary', summaries ? summary : 'All 99 are done.');
    night.clock.sleepUntil(at);
    night.clock.advance(60_000);
    await night.daemon.idle();
  }
}
const openMailroom = (page: import('@playwright/test').Page) =>
  page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();

test('three nights away read as one summary, with each update a click away', async ({
  night,
  open,
}) => {
  await awayFor(night, true);
  const page = await open();
  await openMailroom(page);
  const digest = page.getByRole('region', { name: '3 updates' });
  await expect(digest).toContainText('the electric bill is paid');
  await expect(digest).not.toContainText('Nothing else needs you');
  await expect(
    digest.getByRole('button', { name: 'Summarize for me' }),
  ).toBeHidden();
  if (shots) await page.screenshot({ path: `${shots}/90-summary.png` });

  await digest.getByRole('button', { name: 'Show 3 updates' }).click();
  // One line each, newest first.
  await expect(digest.locator('.updates > div')).toContainText([
    'Your parcel arrived.',
    'Priya moved the design review',
    'Your electric bill is due Friday, $84.',
  ]);
  if (shots) await page.screenshot({ path: `${shots}/91-updates.png` });
  await digest.getByRole('button', { name: /electric bill is due/ }).click();
  await expect(digest).toContainText('Nothing else needs you');
  await expect(digest.getByRole('button', { name: /^Worked/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/92-one-update.png` });
});

test('without a summary, the newest update shows and one can be asked for', async ({
  night,
  open,
}) => {
  await awayFor(night, false);
  const page = await open();
  await openMailroom(page);
  const digest = page.getByRole('region', { name: '3 updates' });
  await expect(digest).toContainText('The electric bill was paid.');
  await expect(digest).not.toContainText('Priya');
  if (shots) await page.screenshot({ path: `${shots}/93-ask.png` });
  night.model.script('a summary', 'The bill is paid and your parcel arrived.');
  await digest.getByRole('button', { name: 'Summarize for me' }).click();
  await expect(digest).toContainText('The bill is paid and your parcel');

  // It was read, so what comes next stands on its own.
  night.model.script('Mailroom', 'A new thing came up.');
  await night.api.runAgent({ agentId: 'inbox' });
  await expect(page.getByText('A new thing came up.')).toBeVisible();
  await expect(digest).toBeVisible();
});
