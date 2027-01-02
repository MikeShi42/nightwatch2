import type { Harness } from '@nightwatch/testkit';
import { expect, test } from './app.ts';

const shots = process.env.SCREENS;

const reply = {
  call: 'reply_email',
  args: {
    replies: [{ id: '1', body: 'Thursday at 2:00 works for me.' }],
    title: 'Reply to Priya about Thursday',
    reason: 'You’re free at 2:00',
  },
};
const hotel = {
  call: 'ask_user',
  args: {
    title: 'Pick a hotel',
    reason: 'Held until Sunday',
    topic: 'hotel',
    answers: [{ name: 'Hotel Alma' }, { name: 'Casa Verde' }],
  },
};
const rent = {
  call: 'remind_user',
  args: { title: 'Pay rent', reason: 'Due January 5', topic: 'rent' },
};
const fare = {
  call: 'tell_user',
  args: {
    title: 'Lisbon fares dropped',
    reason: '$412, the lowest this month',
    topic: 'fares',
    important: true,
    facts: [{ name: 'Dates', value: 'March 4 to 11' }],
  },
};
const parcel = {
  call: 'tell_user',
  args: {
    title: 'Your parcel is at the door',
    reason: 'It came this afternoon',
    topic: 'parcel',
    facts: [{ name: 'Left at', value: 'The front door' }],
  },
};

async function withItems(night: Harness) {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script(
    'Mailroom',
    [parcel, reply, hotel, rent, fare],
    'Five things came up.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
}

test('one message answers the list, and nothing happens until Do', async ({
  night,
  open,
}) => {
  await withItems(night);
  const page = await open();
  await page.setViewportSize({ width: 1280, height: 860 });
  const list = page.getByRole('complementary', { name: 'Open items' });
  await expect(list.getByRole('heading', { level: 2 })).toHaveText([
    '3 need you',
    'Action needed',
    'Important',
    'FYI',
  ]);
  if (shots) await page.screenshot({ path: `${shots}/c1-main.png` });
  night.model.script(
    'Main',
    [
      {
        call: 'plan_items',
        args: {
          items: [
            {
              number: 1,
              words: 'say see you then',
              does: 'yes',
              message: 'See you then.',
            },
            {
              number: 2,
              words: 'yes',
              does: 'unclear',
              question: 'Hotel Alma or Casa Verde?',
            },
            { number: 3, words: 'paid', does: 'yes' },
          ],
        },
      },
    ],
    'Two are ready. Which hotel?',
  );
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('1 say see you then, 2 yes, rent is paid');
  await message.press('Enter');
  await expect(page.getByText('2 ready')).toBeVisible();
  await expect(list.getByText('See you then.')).toBeVisible();
  await expect(list.getByText('Hotel Alma or Casa Verde?')).toBeVisible();
  // The old words can't be sent by mistake.
  await expect(list.getByRole('button', { name: 'Send reply' })).toHaveCount(0);
  expect(night.mail.sent).toEqual([]);
  if (shots) await page.screenshot({ path: `${shots}/c2-planned.png` });
  await page.getByRole('button', { name: 'Do all 2' }).click();
  await expect(list.getByRole('heading', { level: 2 }).first()).toHaveText(
    '1 needs you',
  );
  expect(night.mail.sent.map(({ body }) => body)).toEqual(['See you then.']);
  await expect(page.getByRole('button', { name: /^Do / })).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/c3-done.png` });
});

test('arrow keys go through the list one at a time', async ({
  night,
  open,
}) => {
  await withItems(night);
  const page = await open();
  await page.setViewportSize({ width: 1280, height: 860 });
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.press('ArrowDown');
  await expect(page.getByText('About 1.')).toBeVisible();
  await message.fill('yes');
  await message.press('Enter');
  await expect(page.getByText('About 2. Pick a hotel')).toBeVisible();
  await expect(message).toBeFocused();
  await expect(page.getByText('1 reply so far')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/c4-about.png` });
  await message.press('ArrowDown');
  await message.fill('paid');
  await message.press('Enter');
  await message.press('Escape');
  await expect(page.getByText(/^About /)).toHaveCount(0);
  await page.getByRole('button', { name: 'Send all 2' }).click();
  await expect(page.locator('.mine').last()).toHaveText(/1\. yes\s*3\. paid/);
});

test('what an agent cleared is said quietly and can be put back', async ({
  night,
  open,
}) => {
  await withItems(night);
  night.model.script(
    'Mailroom',
    [
      {
        call: 'clear_item',
        args: { topic: 'hotel', why: 'You booked one yesterday' },
      },
    ],
    'Cleared one.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  await page.setViewportSize({ width: 1280, height: 860 });
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Mailroom' })
    .click();
  const list = page.getByRole('complementary', { name: 'Open items' });
  const cleared = list.getByRole('button', { name: 'Cleared 1 for you' });
  await expect(cleared).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.cleared-note')).toHaveText(
    'Cleared “Pick a hotel”. You booked one yesterday.',
  );
  await cleared.click();
  if (shots) await page.screenshot({ path: `${shots}/c5-agent.png` });
  await list.getByRole('button', { name: 'Put back Pick a hotel' }).click();
  await expect(cleared).toHaveCount(0);
  await expect(
    list.getByRole('button', { name: /Pick a hotel/ }),
  ).toBeVisible();

  await list.getByRole('button', { name: /Pay rent/ }).click();
  await list.getByRole('button', { name: 'Remind me tomorrow' }).click();
  await expect(list.getByRole('button', { name: 'Tomorrow, 1' })).toBeVisible();
});

test('a narrow window keeps the list behind a button', async ({
  night,
  open,
}) => {
  await withItems(night);
  const page = await open();
  await page.setViewportSize({ width: 760, height: 700 });
  const list = page.getByRole('complementary', { name: 'Open items' });
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: '3 need you', exact: true }).click();
  await expect(list).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/c6-narrow.png` });
  const box = await list.boundingBox();
  const message = await page
    .getByRole('textbox', { name: 'Message' })
    .boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
    message?.y ?? 0,
  );
  await list.getByRole('button', { name: 'Close' }).click();
  await expect(list).toHaveCount(0);
});
