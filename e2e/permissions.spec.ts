import { expect, test } from './app.ts';

const reply = (body: string) => [
  { call: 'reply_email', args: { replies: [{ id: '1', body }] } },
];

test('a permission changed on the page changes what the agent does', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  const page = await open();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Inbox' })
    .click();
  await page.getByRole('tab', { name: 'Permissions' }).click();
  const gmail = page.getByRole('region', { name: 'Gmail' });
  await gmail.getByRole('button', { name: /^Non-reversible/ }).click();
  const choice = gmail.getByRole('group', {
    name: 'Reply in a thread you’re in',
  });
  // Side by side, as designed.
  const [allow, deny] = await Promise.all(
    ['Allow', 'Deny'].map(name =>
      choice.getByRole('button', { name }).boundingBox(),
    ),
  );
  expect(allow?.y).toBe(deny?.y);
  await choice.getByRole('button', { name: 'Allow' }).click();
  await expect(choice.getByRole('button', { name: 'Allow' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  night.model.script('Inbox', reply('Thursday works.'), 'Sent it.');
  await page.getByRole('textbox', { name: 'Message' }).fill('Answer Priya');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sent it.')).toBeVisible();
  expect(night.mail.sent).toHaveLength(1);

  await page.getByRole('tab', { name: 'Permissions' }).click();
  await gmail.getByRole('switch', { name: 'Gmail' }).click();
  await expect(gmail).toContainText('Off. Inbox can’t see or use it.');
  await expect(gmail.getByRole('group')).toHaveCount(0);
});

test('after a yes, the user can say not to ask about that person', async ({
  night,
  open,
}) => {
  await night.setUpInbox();
  await night.api.finishSetup();
  night.model.script(
    'Inbox',
    reply('Thursday works.'),
    'Done.',
    reply('See you there.'),
    'Sent.',
  );
  await night.api.runAgent({ agentId: 'inbox' });
  await night.pending();
  const page = await open();
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(
    page.getByRole('radio', { name: 'To Priya Raman' }),
  ).toBeChecked();
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(0);

  await night.api.runAgent({ agentId: 'inbox' });
  expect(await night.pending()).toEqual([]);
  expect(night.mail.sent).toHaveLength(2);
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Inbox' })
    .click();
  await page.getByRole('tab', { name: 'Permissions' }).click();
  await expect(page.getByText('priya@fernhill.example')).toBeVisible();
  await page.getByRole('button', { name: /^Ask again/ }).click();
  await expect(page.getByText('priya@fernhill.example')).toBeHidden();
});
